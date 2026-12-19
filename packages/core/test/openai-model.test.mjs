// External writer: openAiJsonModel and resolveWriter, loaded from the built dist, fetch mocked.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";

async function load() {
  // Imports the compiled output, so run pnpm build first (root pnpm -r runs build before test).
  return import(new URL("../dist/openai-model.js", import.meta.url).href);
}

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function mockFetch(status, body) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  };
  return calls;
}
const completion = (content) => ({ choices: [{ message: { content }, finish_reason: "stop" }] });
const schema = { type: "object", properties: { a: { type: "string" } }, required: ["a"] };

test("normalizes trailing slashes and sends auth, json_schema payload and model override", async () => {
  const { openAiJsonModel } = await load();
  const calls = mockFetch(200, completion('{"a":"x"}'));
  const m = openAiJsonModel({ apiUrl: "https://api.example.com/v1///", apiKey: "sk-test", defaultModel: "prose" });
  const out = await m.json("@cf/some/model", "sys", "usr", schema);
  assert.deepEqual(out, { a: "x" });
  const [c] = calls;
  assert.equal(c.url, "https://api.example.com/v1/chat/completions");
  assert.equal(c.init.method, "POST");
  assert.equal(c.init.headers.Authorization, "Bearer sk-test");
  assert.equal(c.init.headers["Content-Type"], "application/json");
  assert.equal(c.body.model, "prose");
  assert.deepEqual(c.body.messages, [{ role: "system", content: "sys" }, { role: "user", content: "usr" }]);
  assert.deepEqual(c.body.response_format, { type: "json_schema", json_schema: { name: "output", strict: true, schema } });
  assert.equal(c.body.max_tokens, 16384);
});

test("uses the pipeline's model name when no default model is set", async () => {
  const { openAiJsonModel } = await load();
  const calls = mockFetch(200, completion('{"a":"x"}'));
  await openAiJsonModel({ apiUrl: "https://api.example.com/v1", apiKey: "k" }).json("pipeline-model", "s", "u", schema);
  assert.equal(calls[0].body.model, "pipeline-model");
});

test("parses JSON wrapped in a code fence", async () => {
  const { openAiJsonModel } = await load();
  mockFetch(200, completion('```json\n{"a":"fenced"}\n```'));
  const out = await openAiJsonModel({ apiUrl: "https://api.example.com/v1", apiKey: "k" }).json("m", "s", "u", schema);
  assert.deepEqual(out, { a: "fenced" });
});

test("throws with the HTTP status and a body snippet on non-2xx", async () => {
  const { openAiJsonModel } = await load();
  mockFetch(401, '{"error":"bad key"}');
  await assert.rejects(
    () => openAiJsonModel({ apiUrl: "https://api.example.com/v1", apiKey: "k" }).json("m", "s", "u", schema),
    /HTTP 401.*bad key/,
  );
});

test("throws a clear error when the model returns invalid JSON", async () => {
  const { openAiJsonModel } = await load();
  mockFetch(200, completion("this is not json at all"));
  await assert.rejects(
    () => openAiJsonModel({ apiUrl: "https://api.example.com/v1", apiKey: "k" }).json("m", "s", "u", schema),
    /not JSON/,
  );
});

test("resolveWriter returns null when the key is unset", async () => {
  const { resolveWriter } = await load();
  assert.equal(resolveWriter({}), null);
  assert.equal(resolveWriter({ WRITER_API_URL: "https://x/v1", WRITER_MODEL: "prose" }), null);
});

test("resolveWriter throws when the key is set without a URL or a model", async () => {
  const { resolveWriter } = await load();
  assert.throws(() => resolveWriter({ WRITER_API_KEY: "k", WRITER_MODEL: "prose" }), /WRITER_API_URL/);
  assert.throws(() => resolveWriter({ WRITER_API_KEY: "k", WRITER_API_URL: "https://x/v1" }), /WRITER_MODEL/);
});

test("resolveWriter returns the writer when all three are set", async () => {
  const { resolveWriter } = await load();
  const calls = mockFetch(200, completion('{"a":"ok"}'));
  const w = resolveWriter({ WRITER_API_KEY: "k", WRITER_API_URL: "https://api.slashy.com/v1/", WRITER_MODEL: "prose" });
  assert.equal(w.model, "prose");
  assert.deepEqual(await w.ai.json("ignored", "s", "u", schema), { a: "ok" });
  assert.equal(calls[0].url, "https://api.slashy.com/v1/chat/completions");
  assert.equal(calls[0].body.model, "prose");
});
