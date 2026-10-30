import pc from "picocolors";
import {
  scoreTerm,
  suggestGlossarySize,
  type CrawledPage,
  type Faq,
  type Term,
  type SiteBrand,
  FRAMINGS,
} from "@tooltips-help/core";
import { loadPrompt } from "@tooltips-help/core/prompts";
import { loadConfig, readState, writeState } from "../state.js";
import { WorkersAI, estimateNeurons } from "../providers/workers-ai.js";
import { DIGEST_SCHEMA, FAQS_SCHEMA, TERMS_SCHEMA, VARIANTS_SCHEMA, BRAND_SCHEMA } from "../schemas.js";

interface Digest { url: string; summary: string; terms: string[] }

export async function generate(opts: { quality?: boolean }) {
  const cfg = loadConfig();
  const pages = readState<CrawledPage[]>("pages");
  if (!pages?.length) throw new Error("No crawl found. Run: tooltips-help crawl");
  const ai = new WorkersAI(cfg);
  const siteName = cfg.site.name ?? new URL(cfg.site.url).hostname;
  const copyModel = opts.quality || cfg.generation.useQualityTier ? cfg.models.copywriteQuality : cfg.models.copywrite;

  const totalTokens = Math.round(pages.reduce((a, p) => a + p.wordCount, 0) * 1.3);
  console.log(pc.cyan(`~${totalTokens.toLocaleString()} input tokens across ${pages.length} pages`));
  console.log(pc.dim(`Estimated neurons: digest ${estimateNeurons(totalTokens, cfg.models.digest)}, copywriting ${estimateNeurons(60_000, copyModel)} (${copyModel})`));

  // 1. Digest: per-page summaries and raw term candidates. Batched to fit the model's context.
  const digests: Digest[] = [];
  for (const batch of chunk(pages, 40)) {
    const body = batch.map((p) => `URL: ${p.url}\nTITLE: ${p.title}\n${p.text.slice(0, 6000)}`).join("\n\n---\n\n");
    const out = await ai.json<{ pages: Digest[] }>(cfg.models.digest, "Return only JSON.", loadPrompt("digest", { siteName, siteUrl: cfg.site.url, pages: body }), DIGEST_SCHEMA);
    digests.push(...out.pages);
  }
  writeState("digests", digests);

  // 2. FAQs from the summaries.
  const summaries = digests.map((d) => `${d.url}\n${d.summary}`).join("\n\n");
  const faqOut = await ai.json<{ faqs: Omit<Faq, "id" | "approved">[] }>(cfg.models.extract, "Return only JSON.", loadPrompt("faqs", { siteName, target: cfg.generation.faqTarget, summaries }), FAQS_SCHEMA);
  const faqs: Faq[] = faqOut.faqs.map((f, i) => ({ ...f, id: `faq-${i + 1}`, approved: true }));
  writeState("faqs", faqs);

  // 3. Candidate terms with stats, then score and suggest a glossary size.
  const candidates = buildCandidates(digests, pages, faqs);
  for (const c of candidates) c.score = scoreTerm(c, pages.length);
  const suggestion = suggestGlossarySize(pages, candidates, cfg.generation.glossaryFloor, cfg.generation.glossaryCeiling);
  writeState("size-suggestion", suggestion);
  const target = cfg.generation.glossaryTarget ?? suggestion.suggested;
  console.log(pc.cyan(`Glossary size: ${target} (${cfg.generation.glossaryTarget ? "from config" : "suggested"}). ${suggestion.reasoning.join(" ")}`));

  // 4. Definitions for the top candidates.
  const top = [...candidates].sort((a, b) => b.score - a.score).slice(0, Math.round(target * 1.3));
  const termOut = await ai.json<{ terms: Array<Pick<Term, "term" | "aliases" | "definition" | "relatedFaqIds">> }>(
    cfg.models.extract,
    "Return only JSON.",
    loadPrompt("terms", {
      siteName,
      maxChars: cfg.generation.variantMaxChars,
      candidates: top.map((t) => `${t.term} | pages: ${t.stats.pagesSeen} | definedInPlace: ${t.stats.definedInPlace}`).join("\n"),
      faqs: faqs.map((f) => `${f.id}: ${f.question}`).join("\n"),
    }),
    TERMS_SCHEMA,
  );
  const terms: Term[] = termOut.terms.slice(0, target).map((t, i) => {
    const stats = top.find((c) => c.term.toLowerCase() === t.term.toLowerCase())?.stats ?? { pagesSeen: 1, occurrences: 1, definedInPlace: false, faqMentions: 0 };
    const cand = top.find((c) => c.term.toLowerCase() === t.term.toLowerCase());
    const term: Term = {
      ...t,
      id: `term-${i + 1}`,
      stats,
      score: 0,
      approved: true,
      variants: [],
      pages: cand?.pages ?? [],
      example: cand?.example,
      glossaryPage: cfg.glossaryPages.enabled,
    };
    term.score = scoreTerm(term, pages.length);
    return term;
  });

  // 5. Five framings per term. This is the quality-critical pass.
  for (const t of terms) {
    const v = await ai.json<{ variants: Array<{ framing: string; text: string }> }>(copyModel, "Return only JSON.", loadPrompt("variants", { term: t.term, siteName, definition: t.definition, maxChars: cfg.generation.variantMaxChars }), VARIANTS_SCHEMA);
    t.variants = FRAMINGS.map((f) => ({
      framing: f,
      text: (v.variants.find((x) => x.framing === f)?.text ?? t.definition).slice(0, cfg.generation.variantMaxChars),
      approved: true,
    }));
    process.stdout.write(pc.dim("."));
  }
  console.log();
  writeState("terms", terms);

  // 6. Brand tokens for glossary pages, from the homepage.
  if (cfg.glossaryPages.enabled) {
    const html = await (await fetch(cfg.site.url)).text();
    const brand = await ai.json<SiteBrand>(cfg.models.extract, "Return only JSON.", loadPrompt("brand", { siteName, html: html.slice(0, 40_000) }), BRAND_SCHEMA);
    writeState("brand", { ...brand, siteName });
  }

  console.log(pc.green(`${faqs.length} FAQs, ${terms.length} terms with ${FRAMINGS.length} variants each.`));
  console.log(pc.dim(`${ai.spent.calls} calls, ${ai.spent.inputTokens.toLocaleString()} in / ${ai.spent.outputTokens.toLocaleString()} out tokens`));
  console.log(`Next: tooltips-help review`);
}

function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

/** Merge per-page term mentions into candidates with stats. */
function buildCandidates(digests: Digest[], pages: CrawledPage[], faqs: Faq[]): Term[] {
  const map = new Map<string, Term>();
  const faqText = faqs.map((f) => `${f.question} ${f.answer}`).join(" ").toLowerCase();
  for (const d of digests) {
    const page = pages.find((p) => p.url === d.url);
    const lower = page?.text.toLowerCase() ?? "";
    for (const raw of d.terms) {
      const key = raw.toLowerCase().trim();
      if (!key) continue;
      const t: Term = map.get(key) ?? {
        id: key, term: raw.trim(), aliases: [], definition: "", variants: [], approved: true, relatedFaqIds: [], score: 0,
        stats: { pagesSeen: 0, occurrences: 0, definedInPlace: false, faqMentions: 0 },
        pages: [], glossaryPage: false,
      };
      const count = countOccurrences(lower, key);
      t.stats.pagesSeen++;
      t.stats.occurrences += count;
      if (page) {
        t.pages.push({ url: page.url, title: page.title, count });
        t.pages.sort((a, b) => b.count - a.count);
        if (!t.example || count > (t.pages[1]?.count ?? 0)) {
          const sentence = findSentence(page.text, key);
          if (sentence) t.example = { sentence, url: page.url, title: page.title };
        }
      }
      // Heuristic: "X is", "X means", "X refers to" near the term suggests an in-place definition.
      if (new RegExp(`${escapeRe(key)}\\s+(is|means|refers to|stands for)\\b`).test(lower)) t.stats.definedInPlace = true;
      map.set(key, t);
    }
  }
  for (const t of map.values()) t.stats.faqMentions = countOccurrences(faqText, t.id);
  return [...map.values()];
}

/** First sentence containing the term, trimmed to a card-friendly length. */
function findSentence(text: string, key: string): string | null {
  const re = new RegExp(`[^.!?]*\\b${escapeRe(key)}\\b[^.!?]*[.!?]?`, "i");
  const m = re.exec(text);
  if (!m) return null;
  const s = m[0].trim();
  return s.length > 220 ? s.slice(0, 217).trimEnd() + "..." : s;
}

function countOccurrences(hay: string, needle: string): number {
  if (!needle) return 0;
  return hay.split(needle).length - 1;
}
function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
