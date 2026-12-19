import pc from "picocolors";
import {
  buildCandidates, resolveWriter, runBrand, runDigest, runFaqs, runTerms, runVariants,
  type CrawledPage, type JsonModel, type PipelineOpts, type Prompts, type Term,
} from "@tooltips-help/core";
import { loadPrompt } from "@tooltips-help/core/prompts";
import { loadConfig, readState, writeState } from "../state.js";
import { WorkersAI, estimateNeurons } from "../providers/workers-ai.js";

export async function generate(opts: { quality?: boolean; stale?: boolean }) {
  const cfg = loadConfig();
  const pages = readState<CrawledPage[]>("pages");
  if (!pages?.length) throw new Error("No crawl found. Run: tooltips-help crawl");
  const ai = new WorkersAI(cfg);
  const siteName = cfg.site.name ?? new URL(cfg.site.url).hostname;
  const copyModel = opts.quality || cfg.generation.useQualityTier ? cfg.models.copywriteQuality : cfg.models.copywrite;
  // Optional external writer for FAQs, terms and framings. Digest and brand stay on Workers AI.
  const writer = resolveWriter(process.env);
  if (writer) console.log(pc.dim(`External writer active: FAQs, terms and framings go to ${process.env.WRITER_API_URL} (model ${writer.model}).`));
  const writerAi = writer?.ai ?? ai;
  const writerModels = writer ? { ...cfg.models, extract: writer.model } : cfg.models;
  const writerCopyModel = writer ? writer.model : copyModel;
  const prompts: Prompts = { digest: loadPrompt("digest"), faqs: loadPrompt("faqs"), terms: loadPrompt("terms"), variants: loadPrompt("variants"), brand: loadPrompt("brand") };
  if (opts.stale) return rewriteStale(cfg, writerAi, writerCopyModel, prompts, siteName);
  const o: PipelineOpts = {
    siteName, siteUrl: cfg.site.url, faqTarget: cfg.generation.faqTarget, glossaryTarget: cfg.generation.glossaryTarget,
    glossaryFloor: cfg.generation.glossaryFloor, glossaryCeiling: cfg.generation.glossaryCeiling,
    variantMaxChars: cfg.generation.variantMaxChars, glossaryPages: cfg.glossaryPages.enabled,
  };

  const totalTokens = Math.round(pages.reduce((a, p) => a + p.wordCount, 0) * 1.3);
  console.log(pc.cyan(`~${totalTokens.toLocaleString()} input tokens across ${pages.length} pages`));
  // Digest output is a few hundred tokens per batch; framings are five short lines per term. Both are rough.
  const est = estimateNeurons(totalTokens, cfg.models.digest, Math.round(totalTokens * 0.05)) + estimateNeurons(60_000, copyModel, 20_000);
  console.log(pc.dim(`Estimated neurons: about ${est.toLocaleString()} (digest on ${cfg.models.digest}, framings on ${copyModel}). Free allowance is 10,000 a day.`));

  const digests = await runDigest(ai, cfg.models, prompts, o, pages, (d, t) => process.stdout.write(pc.dim(`digest ${d}/${t}\r`)));
  writeState("digests", digests);
  const faqs = await runFaqs(writerAi, writerModels, prompts, o, digests);
  writeState("faqs", faqs);

  const { candidates, suggestion } = buildCandidates(digests, pages, faqs);
  const sug = suggestion(o.glossaryFloor, o.glossaryCeiling);
  writeState("size-suggestion", sug);
  const target = o.glossaryTarget ?? sug.suggested;
  console.log(pc.cyan(`Glossary size: ${target} (${o.glossaryTarget ? "from config" : "suggested"}). ${sug.reasoning.join(" ")}`));

  const terms: Term[] = await runTerms(writerAi, writerModels, prompts, o, candidates, faqs, target, pages.length);
  for (const t of terms) {
    t.variants = await runVariants(writerAi, writerCopyModel, prompts, o, t);
    process.stdout.write(pc.dim("."));
  }
  console.log();
  writeState("terms", terms);

  if (cfg.glossaryPages.enabled || cfg.help.enabled) {
    const html = await (await fetch(cfg.site.url)).text();
    writeState("brand", await runBrand(ai, cfg.models.extract, prompts, siteName, html));
  }

  console.log(pc.green(`${faqs.length} FAQs, ${terms.length} terms with 5 variants each.`));
  console.log(pc.dim(`${ai.spent.calls} calls, ${ai.spent.inputTokens.toLocaleString()} in / ${ai.spent.outputTokens.toLocaleString()} out tokens`));
  console.log(`Next: tooltips-help review`);
}

/** `generate --stale`: rewrite framings only for terms edited in review, keeping each framing's approve/skip choice. */
async function rewriteStale(cfg: ReturnType<typeof loadConfig>, ai: JsonModel, copyModel: string, prompts: Prompts, siteName: string) {
  const terms = readState<Term[]>("terms") ?? [];
  const stale = terms.filter((t) => t.variantsStale);
  if (!stale.length) { console.log("No edited definitions to rewrite."); return; }
  const o: PipelineOpts = {
    siteName, siteUrl: cfg.site.url, faqTarget: cfg.generation.faqTarget, glossaryTarget: cfg.generation.glossaryTarget,
    glossaryFloor: cfg.generation.glossaryFloor, glossaryCeiling: cfg.generation.glossaryCeiling,
    variantMaxChars: cfg.generation.variantMaxChars, glossaryPages: cfg.glossaryPages.enabled,
  };
  console.log(pc.cyan(`Rewriting framings for ${stale.length} edited ${stale.length === 1 ? "term" : "terms"} on ${copyModel}`));
  for (const t of stale) {
    const approvedBefore = new Set(t.variants.filter((v) => v.approved).map((v) => v.framing));
    const fresh = await runVariants(ai, copyModel, prompts, o, t);
    t.variants = fresh.map((v) => ({ ...v, approved: approvedBefore.has(v.framing) }));
    t.variantsStale = false;
    process.stdout.write(pc.dim("."));
  }
  console.log();
  writeState("terms", terms);
  console.log(pc.green(`${stale.length} ${stale.length === 1 ? "term" : "terms"} rewritten. Review, then build and deploy.`));
}
