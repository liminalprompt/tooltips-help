// Review gate: nothing the owner has not explicitly kept may publish.
// Runs the real publish() from src/publish.ts (bundled with esbuild) against an in-memory KV.
import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

async function load() {
  const out = await build({
    stdin: {
      contents: 'export { publish } from "./src/publish.ts"; export { defaultConfig } from "./src/state.ts";',
      resolveDir: root,
      loader: "ts",
    },
    bundle: true, write: false, format: "esm", platform: "node", target: "es2022", logLevel: "silent",
  });
  const code = out.outputFiles[0].text;
  return import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
}

function kv(seed) {
  const m = new Map(Object.entries(seed));
  return {
    m,
    async get(key, type) { const v = m.get(key); if (v === undefined) return null; return type === "json" || type?.type === "json" ? JSON.parse(v) : v; },
    async put(key, value) { m.set(key, typeof value === "string" ? value : String(value)); },
    async delete(key) { m.delete(key); },
  };
}

const term = (id, name, flags) => ({
  id, term: name, aliases: [], definition: name + " means a thing the owner can read.",
  variants: [{ framing: "plain", text: name + " plain", approved: true }],
  stats: { pagesSeen: 1, occurrences: 1, definedInPlace: false, faqMentions: 0 },
  score: 1, relatedFaqIds: [], pages: [], glossaryPage: true, ...flags,
});
const faq = (id, question, flags) => ({ id, question, answer: question + " Answer text.", topic: "General", sourceUrls: [], ...flags });

test("publish only includes terms and FAQs the owner explicitly kept", async () => {
  const { publish, defaultConfig } = await load();
  // Freshly generated items are approved: true and carry no reviewed flag (core/src/pipeline.ts).
  const terms = [
    term("term-1", "Keptword", { approved: true, reviewed: true }),
    term("term-2", "Neverreached", { approved: true }),
    term("term-3", "Resetword", { approved: true, reviewed: false }),
    term("term-4", "Skippedword", { approved: false, reviewed: true }),
  ];
  const faqs = [
    faq("faq-1", "Kept question?", { approved: true, reviewed: true }),
    faq("faq-2", "Never reviewed question?", { approved: true }),
    faq("faq-3", "Excluded question?", { approved: false, reviewed: true }),
  ];
  const CACHE = kv({
    config: JSON.stringify(defaultConfig("https://example.com")),
    "state:terms": JSON.stringify(terms),
    "state:faqs": JSON.stringify(faqs),
  });
  const res = await publish({ CACHE }, "https://worker.example");

  const bundle = JSON.parse(CACHE.m.get("bundle"));
  assert.deepEqual(bundle.terms.map((t) => t.id), ["term-1"], "bundle terms");
  assert.deepEqual(bundle.faqs.map((f) => f.id), ["faq-1"], "bundle faqs");
  assert.equal(res.terms, 1);
  assert.equal(res.faqs, 1);

  // Nothing unreviewed in any published page or agent file either.
  const published = [...CACHE.m].filter(([k]) => k.startsWith("page:") || k === "bundle").map(([, v]) => v).join("\n");
  for (const leak of ["Neverreached", "Resetword", "Skippedword", "Never reviewed question", "Excluded question"]) {
    assert.ok(!published.includes(leak), leak + " must not be published");
  }
  assert.ok(published.includes("Keptword"), "kept word is published");
  assert.ok(published.includes("Kept question"), "kept question is published");
});

test("publish refuses when no word has been kept", async () => {
  const { publish, defaultConfig } = await load();
  const CACHE = kv({
    config: JSON.stringify(defaultConfig("https://example.com")),
    "state:terms": JSON.stringify([term("term-1", "Neverreached", { approved: true })]),
    "state:faqs": JSON.stringify([]),
  });
  await assert.rejects(() => publish({ CACHE }, "https://worker.example"), /No approved words|No kept words/);
});
