import type { Framing, SessionState } from "@tooltips-help/core";
import { FRAMINGS } from "@tooltips-help/core";

/**
 * Tier 2: a tiny multinomial logistic regression trained offline from the site's own
 * event logs (dwell, click-through per framing). Weights ship in KV under "local-model".
 * Until trained, this returns null and the pipeline falls through.
 *
 * Feature vector must match the trainer in the CLI (future: `tooltips-help train`).
 */
export interface LocalModel { weights: Record<Framing, number[]>; bias: Record<Framing, number>; minConfidence: number }

export function features(s: SessionState): number[] {
  return [
    1,
    Math.min(s.visits, 10) / 10,
    s.device === "mobile" ? 1 : 0,
    Math.min(s.pagesThisSession, 10) / 10,
    s.scrollPct / 100,
    s.knownCustomer ? 1 : 0,
    s.cartState === "abandoned" ? 1 : 0,
    s.cartState === "active" ? 1 : 0,
    s.utmCampaign ? 1 : 0,
    s.referrer?.includes("google") ? 1 : 0,
  ];
}

export function predict(m: LocalModel, s: SessionState): { framing: Framing; probabilities: Record<Framing, number> } | null {
  const x = features(s);
  const logits = FRAMINGS.map((f) => (m.bias[f] ?? 0) + x.reduce((a, xi, i) => a + xi * (m.weights[f]?.[i] ?? 0), 0));
  const max = Math.max(...logits);
  const exps = logits.map((l) => Math.exp(l - max));
  const sum = exps.reduce((a, b) => a + b, 0);
  const probabilities = Object.fromEntries(FRAMINGS.map((f, i) => [f, exps[i] / sum])) as Record<Framing, number>;
  const best = FRAMINGS.reduce((a, b) => (probabilities[a] >= probabilities[b] ? a : b));
  return probabilities[best] >= m.minConfidence ? { framing: best, probabilities } : null;
}
