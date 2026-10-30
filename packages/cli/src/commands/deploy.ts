import { execSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import pc from "picocolors";
import { loadConfig, readState } from "../state.js";
import { syncAiSearchItems } from "../ai-search-items.js";
import type { Bundle } from "@tooltips-help/core";

/**
 * Deploys into the user's own account with wrangler. Creates the KV namespace on first run
 * and writes its id into wrangler.toml, uploads the bundle to KV, deploys the Worker.
 * The token comes from the env or `wrangler login`; this tool never stores it.
 */
export async function deploy() {
  const cfg = loadConfig();
  if (!existsSync("dist/bundle.json")) throw new Error("No dist/bundle.json. Run: tooltips-help build");
  if (!existsSync("dist/worker.js")) throw new Error("No dist/worker.js. Run: tooltips-help build");

  let toml = readFileSync("wrangler.toml", "utf8");
  if (/id = "AUTO"/.test(toml)) {
    console.log(pc.cyan(`Creating KV namespace ${cfg.cloudflare.kvNamespace}`));
    const out = execSync(`npx wrangler kv namespace create ${cfg.cloudflare.kvNamespace}`, { encoding: "utf8" });
    const id = /id\s*=\s*"([0-9a-f]{32})"/.exec(out)?.[1];
    if (!id) throw new Error(`Could not read namespace id from wrangler output:\n${out}`);
    toml = toml.replace(/id = "AUTO"[^\n]*/, `id = "${id}"`);
    writeFileSync("wrangler.toml", toml);
    console.log(pc.green(`KV namespace ${id} written to wrangler.toml`));
  }

  const run = (cmd: string) => {
    console.log(pc.dim(`$ ${cmd}`));
    execSync(cmd, { stdio: "inherit" });
  };
  if (cfg.help.enabled) {
    console.log(pc.cyan(`Ensuring AI Search instance ${cfg.cloudflare.aiSearchInstance}`));
    try {
      execSync(`npx wrangler ai-search create ${cfg.cloudflare.aiSearchInstance} --type builtin`, { stdio: "pipe", encoding: "utf8" });
    } catch (e) {
      const msg = String((e as { stderr?: string; stdout?: string }).stderr ?? (e as Error).message);
      if (!/exist|already/i.test(msg)) throw new Error(`AI Search create failed:\n${msg}`);
    }
    const bundle = readState<Bundle>("bundle");
    if (bundle) await syncAiSearchItems(cfg, bundle, (m) => console.log(pc.green(m)));
  }

  run(`npx wrangler kv key put --binding CACHE --remote bundle --path dist/bundle.json`);
  run(`npx wrangler deploy`);
  console.log(pc.green(`\nDeployed ${cfg.cloudflare.workerName}. Paste the workers.dev URL above into:`));
  console.log(`  <script src="/tooltips-help.js" data-endpoint="https://<url>" defer></script>`);
}
