// Create the AI Search instance the Worker binds to, if it does not exist yet.
// Wrangler (and the Deploy to Cloudflare button) bind to an instance but do not create one,
// so a first deploy fails with error 10360 without this step. Idempotent.
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
const name = toml.match(/instance_name\s*=\s*"([^"]+)"/)?.[1];
if (!name) { console.log("no ai_search binding in wrangler.toml; skipping"); process.exit(0); }

try {
  execSync(`npx wrangler ai-search create ${name} --type builtin`, { stdio: "pipe", encoding: "utf8" });
  console.log(`AI Search instance ${name} created`);
} catch (e) {
  const msg = `${e.stdout ?? ""}${e.stderr ?? ""}${e.message ?? ""}`;
  if (/exist|already|duplicate|409/i.test(msg)) console.log(`AI Search instance ${name} already exists`);
  else { console.error(msg); process.exit(1); }
}
