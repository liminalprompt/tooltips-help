import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import {
  buildCandidates, runBrand, runDigest, runFaqs, runTerms, runVariants, chunk,
  type CrawledPage, type Digest, type Faq, type JsonModel, type PipelineOpts, type Prompts, type Term,
} from "@tooltips-help/core";
import digestMd from "@tooltips-help/core/prompts/digest.md";
import faqsMd from "@tooltips-help/core/prompts/faqs.md";
import termsMd from "@tooltips-help/core/prompts/terms.md";
import variantsMd from "@tooltips-help/core/prompts/variants.md";
import brandMd from "@tooltips-help/core/prompts/brand.md";
import type { Env } from "./env.js";
import { getConfig, getState, setJob, setState } from "./state.js";
import { discover, fetchPage } from "./crawl.js";

const PROMPTS: Prompts = { digest: digestMd, faqs: faqsMd, terms: termsMd, variants: variantsMd, brand: brandMd };

/** Workers AI through the binding, with JSON schema output. No token involved. */
function bindingModel(env: Env): JsonModel {
  return {
    async json<T>(model: string, system: string, user: string, schema: object): Promise<T> {
      const r = (await env.AI.run(model as any, {
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        response_format: { type: "json_schema", json_schema: schema },
        max_tokens: 8192,
      })) as { response?: unknown };
      const out = r.response;
      return (typeof out === "string" ? JSON.parse(out) : out) as T;
    },
  };
}

/**
 * Crawl: discover URLs, then fetch in batches of 10 per step so each step stays well
 * inside subrequest and CPU limits. Pages accumulate in KV; the step returns only counts.
 */
export class CrawlWorkflow extends WorkflowEntrypoint<Env, { siteUrl: string; maxPages: number }> {
  async run(event: WorkflowEvent<{ siteUrl: string; maxPages: number }>, step: WorkflowStep) {
    try { await this.crawl(event, step); }
    catch (e) { await setJob(this.env, "crawl", { status: "error", message: (e as Error).message }); throw e; }
  }
  private async crawl(event: WorkflowEvent<{ siteUrl: string; maxPages: number }>, step: WorkflowStep) {
    const { siteUrl, maxPages } = event.payload;
    const env = this.env;
    await setJob(env, "crawl", { status: "running", message: "Finding pages", done: 0, total: maxPages });

    let queue = await step.do("discover", () => discover(siteUrl, maxPages));
    const seen = new Set<string>(queue);
    const pages: CrawledPage[] = [];
    let batchNo = 0;

    while (queue.length && pages.length < maxPages && batchNo < 200) {
      const batch = queue.splice(0, 10);
      const result = await step.do(`fetch batch ${++batchNo}`, { retries: { limit: 2, delay: "5 seconds" } }, async () => {
        const got = await Promise.all(batch.map((u) => fetchPage(u)));
        return { pages: got.map((g) => g.page).filter((p): p is CrawledPage => !!p), links: got.flatMap((g) => g.links) };
      });
      pages.push(...result.pages);
      for (const l of result.links) if (!seen.has(l) && seen.size < maxPages * 3) { seen.add(l); queue.push(l); }
      await step.do(`save after batch ${batchNo}`, async () => {
        await setState(env, "pages", pages.slice(0, maxPages));
        await setJob(env, "crawl", { message: `${pages.length} pages so far`, done: Math.min(pages.length, maxPages), total: maxPages });
      });
    }
    await step.do("finish", () => setJob(env, "crawl", { status: "done", message: `${Math.min(pages.length, maxPages)} pages crawled`, done: Math.min(pages.length, maxPages), total: Math.min(pages.length, maxPages) }));
  }
}

/**
 * Generate: the same pipeline the CLI runs, split into checkpointed steps so a long
 * site survives retries. Variants run ten terms per step.
 */
export type GenerateParams = { quality?: boolean; scope?: "all" | "stale" };

export class GenerateWorkflow extends WorkflowEntrypoint<Env, GenerateParams> {
  async run(event: WorkflowEvent<GenerateParams>, step: WorkflowStep) {
    try { await (event.payload.scope === "stale" ? this.rewriteStale(event, step) : this.generate(event, step)); }
    catch (e) { await setJob(this.env, "generate", { status: "error", message: (e as Error).message }); throw e; }
  }

  private async setup(event: WorkflowEvent<GenerateParams>) {
    const env = this.env;
    const cfg = await getConfig(env);
    if (!cfg) return null;
    const siteName = cfg.site.name ?? new URL(cfg.site.url).hostname;
    const copyModel = event.payload.quality || cfg.generation.useQualityTier ? cfg.models.copywriteQuality : cfg.models.copywrite;
    const o: PipelineOpts = {
      siteName, siteUrl: cfg.site.url, faqTarget: cfg.generation.faqTarget, glossaryTarget: cfg.generation.glossaryTarget,
      glossaryFloor: cfg.generation.glossaryFloor, glossaryCeiling: cfg.generation.glossaryCeiling,
      variantMaxChars: cfg.generation.variantMaxChars, glossaryPages: cfg.glossaryPages.enabled,
    };
    const say = (message: string, done?: number, total?: number) => setJob(env, "generate", { status: "running", message, done, total });
    return { env, cfg, ai: bindingModel(env), siteName, copyModel, o, say };
  }

  /** Rewrite the framings of terms whose definition was edited in review. Nothing else is touched. */
  private async rewriteStale(event: WorkflowEvent<GenerateParams>, step: WorkflowStep) {
    const s = await this.setup(event);
    if (!s) { await setJob(this.env, "generate", { status: "error", message: "No site configured." }); return; }
    const { env, ai, copyModel, o, say } = s;
    const staleIds = ((await getState<Term[]>(env, "terms")) ?? []).filter((t) => t.variantsStale).map((t) => t.id);
    if (!staleIds.length) { await setJob(env, "generate", { status: "done", message: "No edited definitions to rewrite.", done: 1, total: 1 }); return; }
    await say(`Rewriting framings for ${staleIds.length} edited ${staleIds.length === 1 ? "word" : "words"}`, 0, staleIds.length);
    const groups = Math.ceil(staleIds.length / 10);
    for (let g = 0; g < groups; g++) {
      const ids = new Set(staleIds.slice(g * 10, g * 10 + 10));
      await step.do(`rewrite ${g + 1}/${groups}`, { retries: { limit: 2, delay: "10 seconds" } }, async () => {
        const terms = (await getState<Term[]>(env, "terms")) ?? [];
        for (const t of terms) {
          if (!ids.has(t.id) || !t.variantsStale) continue;
          // Keep the reviewer's approve/skip choice per framing; only the text is new.
          const approvedBefore = new Set(t.variants.filter((v) => v.approved).map((v) => v.framing));
          const fresh = await runVariants(ai, copyModel, PROMPTS, o, t);
          t.variants = fresh.map((v) => ({ ...v, approved: approvedBefore.has(v.framing) }));
          t.variantsStale = false;
        }
        await setState(env, "terms", terms);
      });
      await say(`Rewritten ${Math.min((g + 1) * 10, staleIds.length)} of ${staleIds.length}`, Math.min((g + 1) * 10, staleIds.length), staleIds.length);
    }
    await setJob(env, "generate", { status: "done", message: `Framings rewritten for ${staleIds.length} ${staleIds.length === 1 ? "word" : "words"}. Review, then publish.`, done: staleIds.length, total: staleIds.length });
  }

  private async generate(event: WorkflowEvent<GenerateParams>, step: WorkflowStep) {
    const s = await this.setup(event);
    const pages = (await getState<CrawledPage[]>(this.env, "pages")) ?? [];
    if (!s || !pages.length) { await setJob(this.env, "generate", { status: "error", message: "No crawl yet." }); return; }
    const { env, cfg, ai, siteName, copyModel, o, say } = s;
    await say("Reading your pages", 0, 5);

    const digests = await step.do("digest", { retries: { limit: 2, delay: "10 seconds" } }, async () => {
      const d: Digest[] = await runDigest(ai, cfg.models, PROMPTS, o, pages);
      await setState(env, "digests", d);
      return d.length;
    });
    await say(`Summarized ${digests} pages. Writing questions`, 1, 5);

    const faqCount = await step.do("faqs", { retries: { limit: 2, delay: "10 seconds" } }, async () => {
      const d = (await getState<Digest[]>(env, "digests")) ?? [];
      const faqs: Faq[] = await runFaqs(ai, cfg.models, PROMPTS, o, d);
      await setState(env, "faqs", faqs);
      return faqs.length;
    });
    await say(`${faqCount} questions. Finding words to define`, 2, 5);

    const termCount = await step.do("terms", { retries: { limit: 2, delay: "10 seconds" } }, async () => {
      const d = (await getState<Digest[]>(env, "digests")) ?? [];
      const faqs = (await getState<Faq[]>(env, "faqs")) ?? [];
      const { candidates, suggestion } = buildCandidates(d, pages, faqs);
      const sug = suggestion(o.glossaryFloor, o.glossaryCeiling);
      await setState(env, "size-suggestion", sug);
      const target = o.glossaryTarget ?? sug.suggested;
      const terms = await runTerms(ai, cfg.models, PROMPTS, o, candidates, faqs, target, pages.length);
      await setState(env, "terms", terms);
      return terms.length;
    });
    await say(`${termCount} words. Writing five framings each`, 3, 5);

    const groups = Math.ceil(termCount / 10);
    for (let g = 0; g < groups; g++) {
      await step.do(`variants ${g + 1}/${groups}`, { retries: { limit: 2, delay: "10 seconds" } }, async () => {
        const terms = (await getState<Term[]>(env, "terms")) ?? [];
        for (const t of terms.slice(g * 10, g * 10 + 10)) if (!t.variants.length) t.variants = await runVariants(ai, copyModel, PROMPTS, o, t);
        await setState(env, "terms", terms);
      });
      await say(`Framings written for ${Math.min((g + 1) * 10, termCount)} of ${termCount} words`, 3, 5);
    }

    await step.do("brand", { retries: { limit: 1, delay: "5 seconds" } }, async () => {
      const html = await (await fetch(cfg.site.url)).text();
      await setState(env, "brand", await runBrand(ai, cfg.models.extract, PROMPTS, siteName, html));
    });
    await setJob(env, "generate", { status: "done", message: `${termCount} words and ${faqCount} questions ready to review`, done: 5, total: 5 });
  }
}
