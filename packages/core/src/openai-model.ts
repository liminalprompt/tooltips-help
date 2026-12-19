import type { JsonModel } from "./pipeline.js";
import { parseModelJson } from "./schemas.js";

const SCHEMA_MAPS = ["properties", "$defs", "definitions", "patternProperties", "dependentSchemas"];
const SCHEMA_LISTS = ["anyOf", "oneOf", "allOf", "prefixItems"];
const SCHEMA_NODES = ["items", "additionalItems", "contains", "not", "if", "then", "else", "propertyNames"];

/**
 * Copy of a JSON schema that meets OpenAI strict mode: every object node gets
 * additionalProperties: false, and every property key is listed in required.
 * The input is not mutated. Booleans and non-objects pass through unchanged.
 */
export function toStrictSchema<T>(node: T): T {
  if (Array.isArray(node)) return node.map((n) => toStrictSchema(n)) as T;
  if (!node || typeof node !== "object") return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    if (SCHEMA_MAPS.includes(k) && v && typeof v === "object" && !Array.isArray(v)) {
      out[k] = Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([name, sub]) => [name, toStrictSchema(sub)]));
    } else if (SCHEMA_LISTS.includes(k) && Array.isArray(v)) {
      out[k] = v.map((sub) => toStrictSchema(sub));
    } else if (SCHEMA_NODES.includes(k) || (k === "additionalProperties" && v && typeof v === "object")) {
      out[k] = Array.isArray(v) ? v.map((sub) => toStrictSchema(sub)) : toStrictSchema(v);
    } else {
      out[k] = v;
    }
  }
  const types = Array.isArray(out.type) ? out.type : [out.type];
  if (types.includes("object") || (out.properties && typeof out.properties === "object")) {
    out.additionalProperties = false;
    if (out.properties && typeof out.properties === "object") {
      const keys = Object.keys(out.properties as object);
      const req = Array.isArray(out.required) ? (out.required as string[]) : [];
      out.required = [...req, ...keys.filter((k) => !req.includes(k))];
    }
  }
  return out as T;
}

/**
 * Any OpenAI-compatible Chat Completions endpoint with JSON-schema output. Sends the standard
 * response_format shape, not the Workers AI one that jsonFormat builds.
 * The schema is normalized with toStrictSchema so strict OpenAI-compatible validators accept it.
 * When defaultModel is set it replaces the model name the pipeline passes in.
 */
export function openAiJsonModel(opts: { apiUrl: string; apiKey: string; defaultModel?: string }): JsonModel {
  const endpoint = `${opts.apiUrl.replace(/\/+$/, "")}/chat/completions`;
  return {
    async json<T>(model: string, system: string, user: string, schema: object): Promise<T> {
      const name = opts.defaultModel ?? model;
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${opts.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: name,
          messages: [{ role: "system", content: system }, { role: "user", content: user }],
          response_format: { type: "json_schema", json_schema: { name: "output", strict: true, schema: toStrictSchema(schema) } },
          max_tokens: 16384,
        }),
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`${name}: writer endpoint returned HTTP ${res.status}: ${text.slice(0, 300)}`);
      let body: unknown;
      try { body = JSON.parse(text); }
      catch { throw new Error(`${name}: writer endpoint returned invalid JSON: ${text.slice(0, 300)}`); }
      return parseModelJson<T>(body, name);
    },
  };
}

export interface WriterEnv { WRITER_API_KEY?: string; WRITER_API_URL?: string; WRITER_MODEL?: string }

/** The optional external writer. Null when WRITER_API_KEY is unset, so the default stays on Workers AI. */
export function resolveWriter(env: WriterEnv): { ai: JsonModel; model: string } | null {
  const apiKey = env.WRITER_API_KEY?.trim();
  if (!apiKey) return null;
  const apiUrl = env.WRITER_API_URL?.trim();
  const model = env.WRITER_MODEL?.trim();
  if (!apiUrl) throw new Error("WRITER_API_KEY is set but WRITER_API_URL is missing (for example https://api.slashy.com/v1).");
  if (!model) throw new Error("WRITER_API_KEY is set but WRITER_MODEL is missing (for example prose).");
  return { ai: openAiJsonModel({ apiUrl, apiKey, defaultModel: model }), model };
}
