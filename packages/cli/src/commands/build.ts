import { mkdirSync, writeFileSync, copyFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import pc from "picocolors";
import { renderGlossaryFiles, renderHelpFiles, renderAgentFiles, robotsSnippet, customCssTemplate, DEFAULT_BRAND, type Bundle, type Faq, type Term, type SiteBrand, type OutFile } from "@tooltips-help/core";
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
    excludePaths: cfg.placement.excludePaths,
    skipSensitivePages: cfg.placement.skipSensitivePages,
    glossaryBase: cfg.glossaryPages.enabled ? cfg.glossaryPages.basePath : undefined,
    personalization: cfg.personalization,
    profiles: cfg.profiles,
    help: cfg.help.enabled ? { basePath: cfg.help.basePath, title: cfg.help.title, contactUrl: cfg.help.contactUrl } : undefined,
    agents: cfg.agents.enabled ? { summary: cfg.agents.summary, signals: cfg.agents.signals } : undefined,
    siteUrl: cfg.site.url,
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
    const files = renderGlossaryFiles(bundle, brand, cfg.glossaryPages.basePath, cfg.help.enabled ? { helpBase: cfg.help.basePath, helpTitle: cfg.help.title } : {});
    writeFiles(files, cfg.glossaryPages.basePath, cfg.glossaryPages.outDir, "Glossary page styles.");
    console.log(pc.green(`${files.length - 1} glossary pages -> ${cfg.glossaryPages.outDir}`));
  }
  if (cfg.help.enabled) {
    const files = renderHelpFiles(bundle, brand, { basePath: cfg.help.basePath, title: cfg.help.title, contactUrl: cfg.help.contactUrl, glossaryBase: cfg.glossaryPages.enabled ? cfg.glossaryPages.basePath : undefined });
    writeFiles(files, cfg.help.basePath, cfg.help.outDir, "Help center styles.");
    console.log(pc.green(`help center -> ${cfg.help.outDir}/index.html`));
  }

  if (cfg.agents.enabled) {
    // Where the pages are public: pagesOrigin when the owner routes them onto the site's domain, else the Worker's
    // workers.dev address (unknown until deploy, so a guess the owner can fix by setting pagesOrigin).
    const origin = (cfg.pagesOrigin ?? `https://${cfg.cloudflare.workerName}.workers.dev`).replace(/\/$/, "");
    const files = renderAgentFiles(bundle, { origin, siteUrl: cfg.site.url, helpBase: cfg.help.enabled ? cfg.help.basePath : undefined, glossaryBase: cfg.glossaryPages.enabled ? cfg.glossaryPages.basePath : undefined, summary: cfg.agents.summary });
    mkdirSync("dist/agents", { recursive: true });
    for (const f of files) { const abs = join("dist/agents", f.path); mkdirSync(dirname(abs), { recursive: true }); writeFileSync(abs, f.content); }
    writeFileSync("dist/agents/robots-snippet.txt", robotsSnippet(origin, cfg.agents.signals));
    console.log(pc.green(`${files.length} agent files -> dist/agents (llms.txt, llms-full.txt, glossary.json, Markdown twins)`));
  }

  console.log(pc.green(`dist/bundle.json (${terms.length} terms, ${faqs.length} FAQs)`));
  console.log(`
Add to your site:
  <script src="/tooltips-help.js" data-endpoint="https://${cfg.cloudflare.workerName}.<your-subdomain>.workers.dev" defer></script>
`);
}
