import type { Bundle, Faq, Term, SearchResponse } from "@tooltips-help/core";
import type { Env } from "./env.js";
import { recordEvent } from "./events.js";
import { clefChoice, clefNoul } from "./clef.js";

export interface SearchHit {
  id: string;
  kind: "faq" | "term";
  title: string;
  snippet: string;
  href?: string;
  score: number;
}

/**
 * Help-center search over the reviewed deck only.
 *   1. Retrieve: AI Search hybrid search over items named faq-N.md / term-N.md
 *      (falls back to the client's lexical candidates if the binding is missing).
 *   2. Decide: Clef-flash picks the best answer among the retrieved ids, or declines.
 *   3. Log: a "search" or "search_miss" data point with the normalized query,
 *      so unanswered questions surface as new FAQ candidates in stats. help.searchLog
 *      can reduce this to counts only, or turn it off.
 * Clef never writes text. Everything shown was approved in the review UI.
 */
export async function helpSearch(env: Env, b: Bundle, q: string, lexicalCandidates: string[] = []): Promise<SearchResponse & { results: SearchHit[] }> {
  const query = q.trim().slice(0, 200);
  const norm = query.toLowerCase().replace(/\s+/g, " ");
  const cache = (caches as unknown as { default: Cache }).default;
  const cacheKey = new Request(`https://cache.tooltips-help/search?q=${encodeURIComponent(norm)}&v=${b.generatedAt}`);
  const cached = await cache.match(cacheKey);
  if (cached) return cached.json();

  let ids: string[] = [];
  let scores = new Map<string, number>();
  if (env.HELP_SEARCH) {
    try {
      const r = await env.HELP_SEARCH.search({
        query,
        ai_search_options: { retrieval: { max_num_results: 8, retrieval_type: "hybrid", match_threshold: 0.3 }, query_rewrite: { enabled: false } },
      });
      for (const c of r.chunks) {
        const id = c.item.key.replace(/\.md$/, "");
        if (!scores.has(id) || scores.get(id)! < c.score) scores.set(id, c.score);
      }
      ids = [...scores.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
    } catch (e) { console.error("AI Search retrieval failed:", (e as Error).message); /* fall through to lexical */ }
  }
  if (!ids.length) ids = lexicalCandidates.slice(0, 8);

  const lookup = (id: string): SearchHit | null => {
    const f = b.faqs.find((x) => x.id === id);
    if (f) return { id, kind: "faq", title: f.question, snippet: f.answer, score: scores.get(id) ?? 0 };
    const t = b.terms.find((x) => x.id === id);
    if (t) return { id, kind: "term", title: t.term, snippet: t.definition, href: t.glossaryPage && b.glossaryBase ? `${b.glossaryBase}/${slug(t)}.html` : undefined, score: scores.get(id) ?? 0 };
    return null;
  };
  const results = ids.map(lookup).filter((x): x is SearchHit => !!x);

  let out: SearchResponse & { results: SearchHit[] };
  if (!results.length) {
    out = { best: null, confidence: 0, source: "none", results: [] };
  } else if (results.length === 1 || (results[0].score > 0.85 && results[0].score - (results[1]?.score ?? 0) > 0.25)) {
    // Retrieval is unambiguous; no need to spend a model call.
    out = { best: results[0].id, confidence: results[0].score || 0.9, source: "lexical", results };
  } else {
    out = await clefPick(env, query, results);
  }

  const log = b.help?.searchLog ?? "queries";
  if (log !== "none") recordEvent(env, { type: out.best ? "search" : "search_miss", term: out.best ?? "none", query: log === "queries" ? norm : undefined, t: Date.now() });
  const res = new Response(JSON.stringify(out), { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" } });
  await cache.put(cacheKey, res.clone());
  return out;
}

async function clefPick(env: Env, query: string, results: SearchHit[]): Promise<SearchResponse & { results: SearchHit[] }> {
  try {
    const res = (await env.AI.run("@cf/cloudflare/clef-flash" as any, {
      state: {
        visitor_question: query,
        candidates: Object.fromEntries(results.map((r) => [r.id, { title: r.title, text: r.snippet.slice(0, 300) }])),
      },
      questions: {
        // criteria: { candidateId: short description }; Clef rejects a bare list of choices.
        best: { type: "choice", instructions: "Which candidate best answers the visitor's question?", criteria: Object.fromEntries(results.map((r) => [r.id, r.title.slice(0, 120)])) },
        answered: { type: "noul", instructions: "Does any candidate actually answer the question, rather than just mention related words?" },
      },
    })) as any;
    const pick = clefChoice(res.answers?.best);
    const best = pick.choice;
    const answered = clefNoul(res.answers?.answered, 0);
    const conf = pick.probabilities[best ?? ""] ?? 0;
    if (!best || answered < 0.35) return { best: null, confidence: answered, source: "clef", results };
    const ordered = [results.find((r) => r.id === best)!, ...results.filter((r) => r.id !== best)];
    return { best, confidence: Math.round(conf * 100) / 100, source: "clef", results: ordered };
  } catch (e) {
    console.error("Clef pick failed:", (e as Error).message);
    return { best: results[0].id, confidence: 0.5, source: "lexical", results };
  }
}

function slug(t: Term): string {
  return t.term.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}
export type { Faq };
