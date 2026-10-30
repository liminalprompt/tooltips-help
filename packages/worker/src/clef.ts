import type { Framing, SessionState, Term } from "@tooltips-help/core";
import { FRAMINGS } from "@tooltips-help/core";
import type { Env } from "./env.js";

/**
 * Tier 3: Clef-flash picks a framing. It only chooses among the approved variants,
 * so nothing unreviewed can ever reach a visitor. State is kept compact because
 * hosted Clef truncates long text state.
 */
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
      framings: {
        plain: "simplest explanation for a newcomer",
        value: "why it matters to the visitor",
        trust: "security, compliance, reliability",
        tech: "precise technical detail",
        resume: "brief nudge for a returning visitor who has seen this",
      },
    },
    questions: {
      framing: {
        type: "choice",
        instructions: "Which tooltip framing best helps this visitor understand the term right now?",
        choices: allowed,
      },
      show: {
        type: "noul",
        instructions: "Would a definition tooltip for this term help this visitor rather than get in the way?",
      },
    },
  })) as any;

  const probsRaw: Record<string, number> = res.answers?.framing?.probabilities ?? {};
  const probabilities = Object.fromEntries(FRAMINGS.map((f) => [f, probsRaw[f] ?? 0])) as Record<Framing, number>;
  return {
    framing: (res.answers?.framing?.choice as Framing) ?? "plain",
    show: (res.answers?.show?.noul ?? 1) >= 0.35,
    probabilities,
  };
}
