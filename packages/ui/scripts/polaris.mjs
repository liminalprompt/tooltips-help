// Copy the Polaris token stylesheet into public/ so the review server can serve it.
// Only the :root block (light theme) is kept; the admin UI has no dark mode.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const src = require.resolve("@shopify/polaris-tokens/css/styles.css");
const css = readFileSync(src, "utf8");
const root = css.match(/:root[^{]*\{[^}]*\}/)?.[0];
if (!root) throw new Error("No :root block in Polaris styles.css");
writeFileSync(new URL("../public/polaris.css", import.meta.url), `/* Generated from @shopify/polaris-tokens (MIT). Do not edit; run pnpm build in packages/ui. */\n${root}\n`);
console.log(`polaris.css: ${root.length} bytes`);
