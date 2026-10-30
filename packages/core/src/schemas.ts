/** JSON schemas passed to Workers AI response_format so generation output is typed. */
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
