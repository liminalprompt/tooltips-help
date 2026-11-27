import { FRAMINGS, type CrawledPage, type Faq, type Term, type SiteBrand } from "./types.js";
import { scoreTerm, suggestGlossarySize, type SizeSuggestion } from "./ranking.js";
import { DIGEST_SCHEMA, FAQS_SCHEMA, TERMS_SCHEMA, VARIANTS_SCHEMA, BRAND_SCHEMA } from "./schemas.js";

/**
 * The generation pipeline, independent of where it runs.
 * The CLI drives it with the Workers AI REST API; the admin Worker drives it with the AI binding.
 * Prompts are passed in as text so neither side needs the filesystem.
 */
export interface JsonModel {
  json<T>(model: string, system: string, user: string, schema: object): Promise<T>;
}
export interface Prompts {
  digest: string; faqs: string; terms: string; variants: string; brand: string;
}
export interface PipelineModels { digest: string; extract: string; copywrite: string }
export interface PipelineOpts {
  siteName: string;
  siteUrl: string;
  faqTarget: number;
  glossaryTarget: number | null;
  glossaryFloor: number;
  glossaryCeiling: number;
  variantMaxChars: number;
  glossaryPages: boolean;
}
export interface Digest { url: string; summary: string; terms: string[] }

export function fill(template: string, vars: Record<string, string | number>): string {
  let t = template;
  for (const [k, v] of Object.entries(vars)) t = t.replaceAll(`{{${k}}}`, String(v));
  return t;
}

export function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

/**
 * Pages per digest call. Input fits 40 in the 131K context, but the default digest model is a
 * reasoning model whose thinking counts against the output cap, and 40 pages of summaries plus
 * thinking overran 16K output tokens on about one call in four. 25 leaves room.
 */
export const DIGEST_BATCH = 25;

/** Step 1: per-page summaries and raw term candidates. Batched to fit the digest model's context. */
export async function runDigest(ai: JsonModel, models: PipelineModels, prompts: Prompts, o: PipelineOpts, pages: CrawledPage[], onBatch?: (done: number, total: number) => void): Promise<Digest[]> {
  const digests: Digest[] = [];
  const batches = chunk(pages, DIGEST_BATCH);
  for (const [i, batch] of batches.entries()) {
    const body = batch.map((p) => `URL: ${p.url}\nTITLE: ${p.title}\n${p.text.slice(0, 6000)}`).join("\n\n---\n\n");
    const out = await ai.json<{ pages: Digest[] }>(models.digest, "Return only JSON.", fill(prompts.digest, { siteName: o.siteName, siteUrl: o.siteUrl, pages: body }), DIGEST_SCHEMA);
    if (!Array.isArray(out?.pages)) throw new Error(`${models.digest}: expected { pages: [...] }, got keys ${Object.keys(out ?? {}).join(", ") || typeof out}`);
    digests.push(...out.pages);
    onBatch?.(i + 1, batches.length);
  }
  return digests;
}

/** Step 2: FAQs from the summaries. */
export async function runFaqs(ai: JsonModel, models: PipelineModels, prompts: Prompts, o: PipelineOpts, digests: Digest[]): Promise<Faq[]> {
  const summaries = digests.map((d) => `${d.url}\n${d.summary}`).join("\n\n");
  const out = await ai.json<{ faqs: Array<Omit<Faq, "id" | "approved">> }>(models.extract, "Return only JSON.", fill(prompts.faqs, { siteName: o.siteName, target: o.faqTarget, summaries }), FAQS_SCHEMA);
  if (!Array.isArray(out?.faqs)) throw new Error(`${models.extract}: expected { faqs: [...] }, got keys ${Object.keys(out ?? {}).join(", ") || typeof out}`);
  return out.faqs.map((f, i) => ({ ...f, topic: f.topic || "General", sourceUrls: f.sourceUrls ?? [], id: `faq-${i + 1}`, approved: true }));
}

/** Step 3: merge per-page term mentions into scored candidates with example sentences and page lists. */
export function buildCandidates(digests: Digest[], pages: CrawledPage[], faqs: Faq[]): { candidates: Term[]; suggestion: (floor: number, ceiling: number) => SizeSuggestion } {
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
        stats: { pagesSeen: 0, occurrences: 0, definedInPlace: false, faqMentions: 0 }, pages: [], glossaryPage: false,
      };
      const count = countOccurrences(lower, key);
      t.stats.pagesSeen++;
      t.stats.occurrences += count;
      if (new RegExp(`${escapeRe(key)}\\s+(is|means|refers to|stands for)\\b`).test(lower)) t.stats.definedInPlace = true;
      if (page) {
        t.pages.push({ url: page.url, title: page.title, count });
        t.pages.sort((a, b) => b.count - a.count);
        if (!t.example || count > (t.pages[1]?.count ?? 0)) {
          const sentence = findSentence(page.text, key);
          if (sentence) t.example = { sentence, url: page.url, title: page.title };
        }
      }
      map.set(key, t);
    }
  }
  const candidates = [...map.values()];
  for (const c of candidates) {
    c.stats.faqMentions = countOccurrences(faqText, c.id);
    c.score = scoreTerm(c, pages.length);
  }
  return { candidates, suggestion: (floor, ceiling) => suggestGlossarySize(pages, candidates, floor, ceiling) };
}

/** Step 4: definitions for the top candidates. */
export async function runTerms(ai: JsonModel, models: PipelineModels, prompts: Prompts, o: PipelineOpts, candidates: Term[], faqs: Faq[], target: number, totalPages: number): Promise<Term[]> {
  const top = [...candidates].sort((a, b) => b.score - a.score).slice(0, Math.round(target * 1.3));
  const out = await ai.json<{ terms: Array<Pick<Term, "term" | "aliases" | "definition" | "relatedFaqIds">> }>(
    models.extract, "Return only JSON.",
    fill(prompts.terms, {
      siteName: o.siteName, maxChars: o.variantMaxChars,
      candidates: top.map((t) => `${t.term} | pages: ${t.stats.pagesSeen} | definedInPlace: ${t.stats.definedInPlace}`).join("\n"),
      faqs: faqs.map((f) => `${f.id}: ${f.question}`).join("\n"),
    }), TERMS_SCHEMA);
  if (!Array.isArray(out?.terms)) throw new Error(`${models.extract}: expected { terms: [...] }, got keys ${Object.keys(out ?? {}).join(", ") || typeof out}`);
  return out.terms.slice(0, target).map((t, i) => {
    const cand = top.find((c) => c.term.toLowerCase() === t.term.toLowerCase());
    const term: Term = {
      ...t, aliases: t.aliases ?? [], relatedFaqIds: t.relatedFaqIds ?? [],
      id: `term-${i + 1}`,
      stats: cand?.stats ?? { pagesSeen: 1, occurrences: 1, definedInPlace: false, faqMentions: 0 },
      score: 0, approved: true, variants: [], pages: cand?.pages ?? [], example: cand?.example, glossaryPage: o.glossaryPages,
    };
    term.score = scoreTerm(term, totalPages);
    return term;
  });
}

/** Step 5: five framings for one term. Called per term so a Workflow can checkpoint each. */
export async function runVariants(ai: JsonModel, model: string, prompts: Prompts, o: PipelineOpts, t: Term): Promise<Term["variants"]> {
  const v = await ai.json<{ variants: Array<{ framing: string; text: string }> }>(model, "Return only JSON.", fill(prompts.variants, { term: t.term, siteName: o.siteName, definition: t.definition, maxChars: o.variantMaxChars }), VARIANTS_SCHEMA);
  return FRAMINGS.map((f) => ({
    framing: f,
    text: (v.variants.find((x) => x.framing === f)?.text ?? t.definition).slice(0, o.variantMaxChars),
    approved: true,
  }));
}

/** Step 6: brand tokens from the homepage HTML. */
export async function runBrand(ai: JsonModel, model: string, prompts: Prompts, siteName: string, html: string): Promise<SiteBrand> {
  const b = await ai.json<Omit<SiteBrand, "siteName">>(model, "Return only JSON.", fill(prompts.brand, { siteName, html: html.slice(0, 40_000) }), BRAND_SCHEMA);
  return { ...b, siteName };
}

export function findSentence(text: string, key: string): string | null {
  const re = new RegExp(`[^.!?]*\\b${escapeRe(key)}\\b[^.!?]*[.!?]?`, "i");
  const m = re.exec(text);
  if (!m) return null;
  const s = m[0].trim();
  return s.length > 220 ? s.slice(0, 217).trimEnd() + "..." : s;
}
function countOccurrences(hay: string, needle: string): number {
  return needle ? hay.split(needle).length - 1 : 0;
}
function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
