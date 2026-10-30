import { mkdirSync, writeFileSync, copyFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import pc from "picocolors";
import { renderGlossaryFiles, renderHelpFiles, customCssTemplate, DEFAULT_BRAND, type Bundle, type Faq, type Term, type SiteBrand, type OutFile } from "@tooltips-help/core";
import { loadConfig, readState, writeState } from "../state.js";

/** Emit the reviewed bundle, the client script, the Worker, and the static pages into dist/. */
export async function build() {
  const cfg = loadConfig();
  const terms = (readState<Term[]>("terms") ?? []).filter((t) => t.approved);
  const faqs = (readState<Faq[]>("faqs") ?? []).filter((f) => f.approved);
  if (!terms.length) throw new Error("No approved terms. Run generate and review first.");

  const bundle: Bundle = {
    version: 1,
    generatedAt: new Date().toISOString(),
    siteName: cfg.site.name ?? new URL(cfg.site.url).hostname,
    terms: terms.map((t) => ({ ...t, variants: t.variants.filter((v) => v.approved) })),
    faqs,
    perPageCap: cfg.generation.perPageCap,
    mentions: cfg.generation.mentions,
    glossaryBase: cfg.glossaryPages.enabled ? cfg.glossaryPages.basePath : undefined,
    personalization: cfg.personalization,
    profiles: cfg.profiles,
    help: cfg.help.enabled ? { basePath: cfg.help.basePath, title: cfg.help.title, contactUrl: cfg.help.contactUrl } : undefined,
  };
  mkdirSync("dist", { recursive: true });
  writeFileSync("dist/bundle.json", JSON.stringify(bundle));
  writeState("bundle", bundle);

  const here = dirname(fileURLToPath(import.meta.url));
  const clientDist = join(here, "..", "..", "..", "client", "dist", "tooltips-help.js");
  if (existsSync(clientDist)) copyFileSync(clientDist, "dist/tooltips-help.js");
  else console.log(pc.yellow("Client not built yet; run pnpm build in packages/client."));
  const workerDist = join(here, "..", "..", "..", "worker", "dist", "index.js");
  if (existsSync(workerDist)) copyFileSync(workerDist, "dist/worker.js");
  else console.log(pc.yellow("Worker not built yet; run pnpm build in packages/worker."));

  const brand = readState<SiteBrand>("brand") ?? DEFAULT_BRAND(bundle.siteName);
  const writeFiles = (files: OutFile[], basePath: string, outDir: string, note: string) => {
    for (const f of files) {
      const rel = f.path.startsWith(basePath) ? f.path.slice(basePath.length) : f.path;
      const abs = join(outDir, rel);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, f.content);
    }
    const custom = join(outDir, "custom.css");
    if (!existsSync(custom)) writeFileSync(custom, customCssTemplate(note));
  };
  if (cfg.glossaryPages.enabled) {
    const files = renderGlossaryFiles(bundle, brand, cfg.glossaryPages.basePath);
    writeFiles(files, cfg.glossaryPages.basePath, cfg.glossaryPages.outDir, "Glossary page styles.");
    console.log(pc.green(`${files.length - 1} glossary pages -> ${cfg.glossaryPages.outDir}`));
  }
  if (cfg.help.enabled) {
    const files = renderHelpFiles(bundle, brand, { basePath: cfg.help.basePath, title: cfg.help.title, contactUrl: cfg.help.contactUrl, glossaryBase: cfg.glossaryPages.enabled ? cfg.glossaryPages.basePath : undefined });
    writeFiles(files, cfg.help.basePath, cfg.help.outDir, "Help center styles.");
    console.log(pc.green(`help center -> ${cfg.help.outDir}/index.html`));
  }

  console.log(pc.green(`dist/bundle.json (${terms.length} terms, ${faqs.length} FAQs)`));
  console.log(`
Add to your site:
  <script src="/tooltips-help.js" data-endpoint="https://${cfg.cloudflare.workerName}.<your-subdomain>.workers.dev" defer></script>
`);
}
