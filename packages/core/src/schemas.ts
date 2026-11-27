/** JSON schemas passed to Workers AI response_format so generation output is typed. */

/**
 * The response_format object for a Workers AI call. Models differ in what they expect under
 * json_schema: most take the bare schema (type, properties, ...); the GLM family wants the
 * OpenAI shape ({ name, schema }). Sending both keeps every model happy; unknown keys are ignored.
 */
export function jsonFormat(schema: object): { type: "json_schema"; json_schema: object } {
  return { type: "json_schema", json_schema: { name: "output", schema, ...schema } };
}

/**
 * Pull the model's JSON out of a Workers AI result, whatever shape the model returns.
 * Classic models answer { response } (a string, or already-parsed JSON); the OpenAI-compatible
 * ones (the GLM family among them) answer { choices: [{ message: { content } }] }; the Responses
 * API shape is { output: [{ type: "message", content: [{ type: "output_text", text }] }] }.
 * Reasoning models may wrap thinking in <think> tags or fence the JSON; both are stripped.
 */
export function parseModelJson<T>(result: unknown, model = "model"): T {
  const r = result as Record<string, any> | string | null | undefined;
  let out: unknown;
  if (typeof r === "string") out = r;
  else if (r && typeof r === "object") {
    if (r.response !== undefined && r.response !== null) out = r.response;
    else if (Array.isArray(r.choices)) {
      const c = r.choices[0];
      if (c?.finish_reason === "length") throw new Error(`${model}: output cut off at max_tokens; raise max_tokens or send fewer pages per call`);
      out = c?.message?.content ?? c?.text;
    } else if (Array.isArray(r.output)) {
      const msg = r.output.find((o: any) => o?.type === "message");
      out = msg?.content?.find((p: any) => p?.type === "output_text")?.text ?? msg?.content?.[0]?.text;
    } else if (r.result !== undefined) return parseModelJson<T>(r.result, model);
  }
  if (out === undefined || out === null || out === "") {
    const keys = r && typeof r === "object" ? Object.keys(r).join(", ") : typeof r;
    throw new Error(`${model}: no text in response (top-level keys: ${keys})`);
  }
  if (typeof out !== "string") return out as T;
  let text = out.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) text = fence[1].trim();
  if (!text.startsWith("{") && !text.startsWith("[")) {
    const i = text.search(/[{[]/);
    if (i >= 0) text = text.slice(i);
  }
  try { return JSON.parse(text) as T; }
  catch (e) { throw new Error(`${model}: response is not JSON (${(e as Error).message}): ${text.slice(0, 200)}`); }
}

const str = { type: "string" };
const strArr = { type: "array", items: str };

export const DIGEST_SCHEMA = {
  type: "object",
  properties: {
    pages: {
      type: "array",
      items: { type: "object", properties: { url: str, summary: str, terms: strArr }, required: ["url", "summary", "terms"] },
    },
  },
  required: ["pages"],
};

export const FAQS_SCHEMA = {
  type: "object",
  properties: {
    faqs: {
      type: "array",
      items: { type: "object", properties: { question: str, answer: str, topic: str, sourceUrls: strArr }, required: ["question", "answer", "topic", "sourceUrls"] },
    },
  },
  required: ["faqs"],
};

export const TERMS_SCHEMA = {
  type: "object",
  properties: {
    terms: {
      type: "array",
      items: {
        type: "object",
        properties: { term: str, aliases: strArr, definition: str, relatedFaqIds: strArr },
        required: ["term", "aliases", "definition", "relatedFaqIds"],
      },
    },
  },
  required: ["terms"],
};

export const VARIANTS_SCHEMA = {
  type: "object",
  properties: {
    variants: {
      type: "array",
      items: {
        type: "object",
        properties: { framing: { type: "string", enum: ["plain", "value", "trust", "tech", "resume"] }, text: str },
        required: ["framing", "text"],
      },
    },
  },
  required: ["variants"],
};

export const BRAND_SCHEMA = {
  type: "object",
  properties: {
    fontFamily: str,
    colors: { type: "object", properties: { primary: str, text: str, background: str }, required: ["primary", "text", "background"] },
    logoUrl: str,
    faviconUrl: str,
  },
  required: ["fontFamily", "colors"],
};
