import type { Framing, SessionState, Term } from "@tooltips-help/core";
import { FRAMINGS } from "@tooltips-help/core";
import type { Env } from "./env.js";

/**
 * Clef answer readers. A choice answer carries the chosen id and per-option probabilities; a
 * noul answer carries one probability. Field names are read leniently and the argmax of the
 * probabilities is the fallback, so a renamed field degrades to a still-correct pick.
 */
export function clefChoice(a: any): { choice?: string; probabilities: Record<string, number> } {
  const probabilities: Record<string, number> = a?.probabilities ?? a?.probs ?? a?.distribution ?? {};
  let choice: string | undefined = a?.choice ?? a?.answer ?? a?.label ?? a?.value ?? a?.selected;
  if (typeof choice !== "string") choice = Object.entries(probabilities).sort((x, y) => y[1] - x[1])[0]?.[0];
  return { choice, probabilities };
}
export function clefNoul(a: any, fallback: number): number {
  const v = a?.noul ?? a?.probability ?? a?.p ?? a?.value ?? a?.answer;
  return typeof v === "number" ? v : typeof v === "boolean" ? (v ? 1 : 0) : fallback;
}

/**
 * Tier 3: Clef-flash picks a framing. It only chooses among the approved variants,
 * so nothing unreviewed can ever reach a visitor. State is kept compact because
 * hosted Clef truncates long text state.
 */
const FRAMING_DESC: Record<string, string> = {
  plain: "simplest explanation for a newcomer",
  value: "why it matters to the visitor",
  trust: "security, compliance, reliability",
  tech: "precise technical detail",
  resume: "brief nudge for a returning visitor who has seen this",
};

export async function clefDecide(env: Env, s: SessionState, term: Term): Promise<{ framing: Framing; show: boolean; probabilities: Record<Framing, number> }> {
  const allowed = term.variants.filter((v) => v.approved).map((v) => v.framing);
  const res = (await env.AI.run("@cf/cloudflare/clef-flash" as any, {
    state: {
      term: term.term,
      visitor: {
        visits: s.visits,
        device: s.device,
        referrer: s.referrer ?? null,
        campaign: s.utmCampaign ?? null,
        pages_this_session: s.pagesThisSession,
        scroll_pct: s.scrollPct,
        known_customer: s.knownCustomer,
        cart: s.cartState ?? "none",
      },
      framings: FRAMING_DESC,
    },
    questions: {
      framing: {
        type: "choice",
        instructions: "Which tooltip framing best helps this visitor understand the term right now?",
        // Clef's choice question takes criteria: { optionId: description }, not a list.
        criteria: Object.fromEntries(allowed.map((f) => [f, FRAMING_DESC[f] ?? f])),
      },
      show: {
        type: "noul",
        instructions: "Would a definition tooltip for this term help this visitor rather than get in the way?",
      },
    },
  })) as any;

  const pick = clefChoice(res.answers?.framing);
  const probabilities = Object.fromEntries(FRAMINGS.map((f) => [f, pick.probabilities[f] ?? 0])) as Record<Framing, number>;
  return {
    framing: (pick.choice as Framing) ?? "plain",
    show: clefNoul(res.answers?.show, 1) >= 0.35,
    probabilities,
  };
}
