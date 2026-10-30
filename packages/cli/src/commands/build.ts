import { mkdirSync, writeFileSync, copyFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import pc from "picocolors";
import type { Bundle, Faq, Term, SiteBrand } from "@tooltips-help/core";
import { loadConfig, readState, writeState } from "../state.js";
import { renderGlossaryPages } from "../glossary-pages.js";
import { renderHelpPage } from "../help-page.js";

/** Emit the reviewed bundle, the client script, and optional glossary pages into dist/. */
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
  // The Worker bundle ships inside the CLI package so wrangler.toml can point at dist/worker.js.
  const workerDist = join(here, "..", "..", "..", "worker", "dist", "index.js");
  if (existsSync(workerDist)) copyFileSync(workerDist, "dist/worker.js");
  else console.log(pc.yellow("Worker not built yet; run pnpm build in packages/worker."));

  if (cfg.glossaryPages.enabled) {
    const brand = readState<SiteBrand>("brand");
    if (!brand) throw new Error("No brand tokens. Re-run generate with glossaryPages.enabled.");
    const n = renderGlossaryPages({ ...bundle, terms: bundle.terms.filter((t) => t.glossaryPage) }, brand, cfg.glossaryPages.basePath, cfg.glossaryPages.outDir);
    console.log(pc.green(`${n} glossary pages -> ${cfg.glossaryPages.outDir}`));
  }

  if (cfg.help.enabled) {
    const brand = readState<SiteBrand>("brand") ?? { siteName: bundle.siteName, fontFamily: "system-ui", colors: { primary: "#2f6fde", text: "#1c1c1a", background: "#ffffff" } };
    renderHelpPage(bundle, brand, { basePath: cfg.help.basePath, outDir: cfg.help.outDir, title: cfg.help.title, contactUrl: cfg.help.contactUrl, glossaryBase: cfg.glossaryPages.enabled ? cfg.glossaryPages.basePath : undefined });
    console.log(pc.green(`help center -> ${cfg.help.outDir}/index.html`));
  }

  console.log(pc.green(`dist/bundle.json (${terms.length} terms, ${faqs.length} FAQs)`));
  console.log(`
Add to your site:
  <script src="/tooltips-help.js" data-endpoint="https://${cfg.cloudflare.workerName}.<your-subdomain>.workers.dev" defer></script>
`);
}
