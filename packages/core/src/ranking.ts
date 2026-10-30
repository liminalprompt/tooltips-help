import type { Term, CrawledPage } from "./types.js";

/**
 * Score a term for inclusion. Higher means more worth a tooltip.
 * Frequency across pages matters more than raw occurrences,
 * terms already defined in place are penalized, and FAQ mentions boost.
 */
export function scoreTerm(t: Term, totalPages: number): number {
  const spread = t.stats.pagesSeen / Math.max(totalPages, 1);
  const density = Math.log1p(t.stats.occurrences);
  const faq = Math.log1p(t.stats.faqMentions);
  const penalty = t.stats.definedInPlace ? 0.4 : 1;
  return Math.round((spread * 3 + density + faq * 1.5) * penalty * 100) / 100;
}

export interface SizeSuggestion {
  pages: number;
  candidates: number;
  candidatesOnThreePlusPages: number;
  suggested: number;
  projectedCoverage: number;
  reasoning: string[];
}

/**
 * Suggest a glossary size from what the crawl found.
 * Roughly one term per 2.5 pages, bounded by floor and ceiling,
 * never more than the number of solid candidates.
 */
export function suggestGlossarySize(
  pages: CrawledPage[],
  candidates: Term[],
  floor = 25,
  ceiling = 250,
): SizeSuggestion {
  const reasoning: string[] = [];
  const solid = candidates.filter((c) => c.stats.pagesSeen >= 3);
  let n = Math.round(pages.length / 2.5);
  reasoning.push(`${pages.length} pages at one term per 2.5 pages suggests ${n}.`);

  if (n > solid.length) {
    reasoning.push(`Only ${solid.length} candidates appear on 3+ pages, so capping there.`);
    n = solid.length;
  }
  if (n < floor) {
    reasoning.push(`Below the floor of ${floor}; raising to the floor.`);
    n = Math.min(floor, candidates.length);
  }
  if (n > ceiling) {
    reasoning.push(`Above the ceiling of ${ceiling}; capping.`);
    n = ceiling;
  }

  const chosen = [...candidates].sort((a, b) => b.score - a.score).slice(0, n);
  const covered = new Set<string>();
  // Coverage is approximate here; the real pass has per-page term maps.
  for (const t of chosen) covered.add(t.id);
  const projectedCoverage = Math.min(1, chosen.reduce((acc, t) => acc + t.stats.pagesSeen, 0) / Math.max(pages.length * 2, 1));

  return {
    pages: pages.length,
    candidates: candidates.length,
    candidatesOnThreePlusPages: solid.length,
    suggested: n,
    projectedCoverage: Math.round(projectedCoverage * 100) / 100,
    reasoning,
  };
}

/**
 * Pick which terms get a trigger on a given page: top scored, first occurrence only,
 * capped. The client applies the same rule so server and client agree.
 */
export function pickTermsForPage(pageText: string, terms: Term[], cap: number): Term[] {
  const lower = pageText.toLowerCase();
  return terms
    .filter((t) => t.approved && [t.term, ...t.aliases].some((a) => lower.includes(a.toLowerCase())))
    .sort((a, b) => b.score - a.score)
    .slice(0, cap);
}

/** Match a page path against an exact path or a simple glob (* matches any run of characters). */
export function pathMatches(path: string, pattern: string): boolean {
  if (!pattern.includes("*")) return path === pattern || path === pattern.replace(/\/$/, "") || path.replace(/\/$/, "") === pattern;
  const re = new RegExp("^" + pattern.split("*").map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$");
  return re.test(path);
}
