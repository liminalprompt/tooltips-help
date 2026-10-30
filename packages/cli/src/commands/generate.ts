import pc from "picocolors";
import {
  buildCandidates, runBrand, runDigest, runFaqs, runTerms, runVariants,
  type CrawledPage, type PipelineOpts, type Prompts, type Term,
} from "@tooltips-help/core";
import { loadPrompt } from "@tooltips-help/core/prompts";
import { loadConfig, readState, writeState } from "../state.js";
import { WorkersAI, estimateNeurons } from "../providers/workers-ai.js";

export async function generate(opts: { quality?: boolean }) {
  const cfg = loadConfig();
  const pages = readState<CrawledPage[]>("pages");
  if (!pages?.length) throw new Error("No crawl found. Run: tooltips-help crawl");
  const ai = new WorkersAI(cfg);
  const siteName = cfg.site.name ?? new URL(cfg.site.url).hostname;
  const copyModel = opts.quality || cfg.generation.useQualityTier ? cfg.models.copywriteQuality : cfg.models.copywrite;
  const prompts: Prompts = { digest: loadPrompt("digest"), faqs: loadPrompt("faqs"), terms: loadPrompt("terms"), variants: loadPrompt("variants"), brand: loadPrompt("brand") };
  const o: PipelineOpts = {
    siteName, siteUrl: cfg.site.url, faqTarget: cfg.generation.faqTarget, glossaryTarget: cfg.generation.glossaryTarget,
    glossaryFloor: cfg.generation.glossaryFloor, glossaryCeiling: cfg.generation.glossaryCeiling,
    variantMaxChars: cfg.generation.variantMaxChars, glossaryPages: cfg.glossaryPages.enabled,
  };

  const totalTokens = Math.round(pages.reduce((a, p) => a + p.wordCount, 0) * 1.3);
  console.log(pc.cyan(`~${totalTokens.toLocaleString()} input tokens across ${pages.length} pages`));
  console.log(pc.dim(`Estimated neurons: digest ${estimateNeurons(totalTokens, cfg.models.digest)}, copywriting ${estimateNeurons(60_000, copyModel)} (${copyModel})`));

  const digests = await runDigest(ai, cfg.models, prompts, o, pages, (d, t) => process.stdout.write(pc.dim(`digest ${d}/${t}\r`)));
  writeState("digests", digests);
  const faqs = await runFaqs(ai, cfg.models, prompts, o, digests);
  writeState("faqs", faqs);

  const { candidates, suggestion } = buildCandidates(digests, pages, faqs);
  const sug = suggestion(o.glossaryFloor, o.glossaryCeiling);
  writeState("size-suggestion", sug);
  const target = o.glossaryTarget ?? sug.suggested;
  console.log(pc.cyan(`Glossary size: ${target} (${o.glossaryTarget ? "from config" : "suggested"}). ${sug.reasoning.join(" ")}`));

  const terms: Term[] = await runTerms(ai, cfg.models, prompts, o, candidates, faqs, target, pages.length);
  for (const t of terms) {
    t.variants = await runVariants(ai, copyModel, prompts, o, t);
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
