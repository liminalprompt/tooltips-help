import type { Profile, Rule, SessionState } from "@tooltips-help/core";

/** Tier 1: match a session to the first profile whose rules all hold. Zero cost. */
export function matchProfile(s: SessionState, profiles: Profile[]): Profile | null {
  for (const p of profiles) if (ruleMatches(s, p.rules)) return p;
  return null;
}

function ruleMatches(s: SessionState, r: Rule): boolean {
  if (r.minVisits != null && s.visits < r.minVisits) return false;
  if (r.knownCustomer != null && s.knownCustomer !== r.knownCustomer) return false;
  if (r.cartState && s.cartState !== r.cartState) return false;
  if (r.device && s.device !== r.device) return false;
  if (r.referrerIncludes && !r.referrerIncludes.some((x) => x === "*" || s.referrer?.includes(x))) return false;
  if (r.utmCampaignIncludes && !r.utmCampaignIncludes.some((x) => x === "*" ? Boolean(s.utmCampaign) : s.utmCampaign?.includes(x))) return false;
  return true;
}
