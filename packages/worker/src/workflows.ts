import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import {
  buildCandidates, resolveWriter, runBrand, runDigest, runFaqs, runTerms, runVariants, chunk, jsonFormat, parseModelJson, DIGEST_BATCH,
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
      // Reasoning models (the GLM family) spend output tokens on thinking before the JSON, so the
      // cap is generous; parseModelJson reports a clean error if a model still runs out.
      const r = await env.AI.run(model as any, {
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        response_format: jsonFormat(schema),
        max_tokens: 16384,
      });
      return parseModelJson<T>(r, model);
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
    // Optional external writer for the prose steps. Digest and brand stay on Workers AI.
    const writer = resolveWriter(env);
    const ai = bindingModel(env);
    return {
      env, cfg, ai, siteName, o, say,
      writerAi: writer?.ai ?? ai,
      writerModels: writer ? { ...cfg.models, extract: writer.model } : cfg.models,
      writerCopyModel: writer ? writer.model : copyModel,
    };
  }

  /** Rewrite the framings of terms whose definition was edited in review. Nothing else is touched. */
  private async rewriteStale(event: WorkflowEvent<GenerateParams>, step: WorkflowStep) {
    const s = await this.setup(event);
    if (!s) { await setJob(this.env, "generate", { status: "error", message: "No site configured." }); return; }
    const { env, writerAi, writerCopyModel, o, say } = s;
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
          const fresh = await runVariants(writerAi, writerCopyModel, PROMPTS, o, t);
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
    const { env, cfg, ai, siteName, writerAi, writerModels, writerCopyModel, o, say } = s;
    await say("Reading your pages", 0, 5);

    // One Workflow step per batch of pages. A step may run at most 10 minutes, and a single
    // digest call on a reasoning model takes a minute or two, so one step for all batches times
    // out on any site past about 200 pages. Each step appends its digests to KV, so a retry
    // only redoes its own batch and the admin sees progress after every batch.
    // Digests from an earlier run of the same crawl are kept, so a run that failed later on, or
    // was started again, does not pay for the digest twice. "Crawl again" replaces the pages and
    // the stale digests fall out of the url match below.
    const pageUrls = new Set(pages.map((p) => p.url));
    const kept = ((await getState<Digest[]>(env, "digests")) ?? []).filter((d) => pageUrls.has(d.url));
    const doneUrls = new Set(kept.map((d) => d.url));
    const todo = pages.filter((p) => !doneUrls.has(p.url));
    if (kept.length !== ((await getState<Digest[]>(env, "digests")) ?? []).length) await setState(env, "digests", kept);
    const batches = chunk(todo, DIGEST_BATCH);
    for (const [i, batch] of batches.entries()) {
      await step.do(`digest ${i + 1} of ${batches.length}`, { retries: { limit: 2, delay: "10 seconds" }, timeout: "8 minutes" }, async () => {
        const d = await runDigest(ai, cfg.models, PROMPTS, o, batch);
        const all = ((await getState<Digest[]>(env, "digests")) ?? []).filter((x) => !batch.some((p) => p.url === x.url));
        await setState(env, "digests", [...all, ...d]);
        return d.length;
      });
      await say(`Reading your pages, ${kept.length + Math.min((i + 1) * DIGEST_BATCH, todo.length)} of ${pages.length}`, 0, 5);
    }
    const digests = ((await getState<Digest[]>(env, "digests")) ?? []).length;
    await say(`Summarized ${digests} pages. Writing questions`, 1, 5);

    // FAQs: 100 questions from 300 summaries in one call overran the extraction model's output
    // cap (its reasoning counts too). Summaries go in groups of FAQ_GROUP, each group asked for its
    // share of the target, one step per group; the groups are merged and re-numbered at the end.
    const FAQ_GROUP = 60;
    const faqGroups = chunk((await getState<Digest[]>(env, "digests")) ?? [], FAQ_GROUP);
    await setState(env, "faqs", [] as Faq[]);
    for (const [g, group] of faqGroups.entries()) {
      await step.do(`faqs ${g + 1} of ${faqGroups.length}`, { retries: { limit: 2, delay: "10 seconds" }, timeout: "8 minutes" }, async () => {
        const share = Math.max(5, Math.ceil(o.faqTarget * group.length / Math.max(digests, 1)));
        const part = await runFaqs(writerAi, writerModels, PROMPTS, { ...o, faqTarget: share }, group);
        const all = (await getState<Faq[]>(env, "faqs")) ?? [];
        const merged = [...all, ...part].map((f, i) => ({ ...f, id: `faq-${i + 1}` }));
        await setState(env, "faqs", merged);
        return part.length;
      });
      await say(`Writing questions, ${Math.min((g + 1) * FAQ_GROUP, digests)} of ${digests} pages read`, 1, 5);
    }
    const faqCount = ((await getState<Faq[]>(env, "faqs")) ?? []).length;
    await say(`${faqCount} questions. Finding words to define`, 2, 5);

    // Terms: same shape as FAQs. The top candidates (1.3x the target, as runTerms would pick) are
    // split into groups of TERM_GROUP, each defined in its own step with its share of the target.
    const TERM_GROUP = 40;
    const { topCandidates, target } = await step.do("rank candidates", async () => {
      const d = (await getState<Digest[]>(env, "digests")) ?? [];
      const faqs = (await getState<Faq[]>(env, "faqs")) ?? [];
      const { candidates, suggestion } = buildCandidates(d, pages, faqs);
      const sug = suggestion(o.glossaryFloor, o.glossaryCeiling);
      await setState(env, "size-suggestion", sug);
      const target = o.glossaryTarget ?? sug.suggested;
      const topCandidates = [...candidates].sort((a, b) => b.score - a.score).slice(0, Math.round(target * 1.3));
      await setState(env, "candidates", topCandidates);
      await setState(env, "terms", [] as Term[]);
      return { topCandidates: topCandidates.length, target };
    });
    const termGroups = Math.ceil(topCandidates / TERM_GROUP);
    for (let g = 0; g < termGroups; g++) {
      await step.do(`terms ${g + 1} of ${termGroups}`, { retries: { limit: 2, delay: "10 seconds" }, timeout: "8 minutes" }, async () => {
        const all = (await getState<Term[]>(env, "candidates")) ?? [];
        const group = all.slice(g * TERM_GROUP, g * TERM_GROUP + TERM_GROUP);
        const faqs = (await getState<Faq[]>(env, "faqs")) ?? [];
        const share = Math.max(3, Math.ceil(target * group.length / Math.max(all.length, 1)));
        const part = await runTerms(writerAi, writerModels, PROMPTS, o, group, faqs, share, pages.length);
        const have = (await getState<Term[]>(env, "terms")) ?? [];
        const merged = [...have, ...part].map((t, i) => ({ ...t, id: `term-${i + 1}` }));
        await setState(env, "terms", merged);
        return part.length;
      });
      await say(`Finding words to define, ${Math.min((g + 1) * TERM_GROUP, topCandidates)} of ${topCandidates} candidates`, 2, 5);
    }
    const termCount = ((await getState<Term[]>(env, "terms")) ?? []).length;
    await say(`${termCount} words. Writing five framings each`, 3, 5);

    const groups = Math.ceil(termCount / 10);
    for (let g = 0; g < groups; g++) {
      await step.do(`variants ${g + 1}/${groups}`, { retries: { limit: 2, delay: "10 seconds" } }, async () => {
        const terms = (await getState<Term[]>(env, "terms")) ?? [];
        for (const t of terms.slice(g * 10, g * 10 + 10)) if (!t.variants.length) t.variants = await runVariants(writerAi, writerCopyModel, PROMPTS, o, t);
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
