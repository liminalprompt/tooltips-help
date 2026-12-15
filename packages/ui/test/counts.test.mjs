// Review UI counts: "N of M kept" must count words the owner reached and kept, not every approved default.
// Runs the real counts() and updateStatus() from public/app.js in a vm with a stubbed DOM.
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "public", "app.js"), "utf8");

/** Source text of a top-level function declaration, found by brace matching. */
function fn(name) {
  const start = src.indexOf("function " + name + "(");
  assert.ok(start >= 0, "function " + name + " not found in app.js");
  let i = src.indexOf("{", start), depth = 0;
  for (; i < src.length; i++) { if (src[i] === "{") depth++; else if (src[i] === "}" && --depth === 0) break; }
  return src.slice(start, i + 1);
}

function harness(state) {
  const statuses = [];
  const el = () => ({ hidden: false, disabled: false, textContent: "" });
  const ctx = { state, statuses, status: (s) => statuses.push(s), $: () => el(), renderOverview() {} };
  vm.createContext(ctx);
  const names = ["isKept", "counts", "updateStatus"];
  vm.runInContext(names.filter((n) => src.includes("function " + n + "(")).map(fn).join("\n"), ctx);
  return ctx;
}

const mk = (n, flags) => Array.from({ length: n }, (_, i) => ({ id: "t" + i, approved: true, ...flags(i) }));

test("header counts only words the owner kept (2 reached of 6, all 6 default-approved)", () => {
  const state = { terms: mk(6, (i) => (i < 2 ? { reviewed: true } : {})), faqs: mk(3, (i) => (i === 0 ? { reviewed: true } : {})) };
  const ctx = harness(state);
  assert.equal(ctx.counts().kept, 2);
  assert.equal(ctx.counts().unreviewed, 4);
  assert.equal(ctx.counts().faqs, 1);
  ctx.updateStatus();
  assert.equal(ctx.statuses.at(-1), "2 of 6 kept · 1 questions");
});

test("a skipped word is not counted as kept", () => {
  const state = { terms: [{ approved: false, reviewed: true }, { approved: true, reviewed: true }], faqs: [] };
  const ctx = harness(state);
  assert.equal(ctx.counts().kept, 1);
  assert.equal(ctx.counts().skipped, 1);
});
