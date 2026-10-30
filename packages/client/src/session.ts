/**
 * Collects the compact session state sent with each decision request.
 * First-party only. No fingerprinting. Stored in localStorage under one key.
 */
export interface SessionState {
  element: string;
  visits: number;
  referrer?: string;
  utmCampaign?: string;
  device: "mobile" | "desktop";
  pagesThisSession: number;
  scrollPct: number;
  knownCustomer: boolean;
  cartState?: "none" | "active" | "abandoned";
}

const KEY = "st:session";

export function initSession(): void {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    const now = Date.now();
    const newVisit = !s.last || now - s.last > 30 * 60 * 1000;
    const next = {
      visits: (s.visits ?? 0) + (newVisit ? 1 : 0),
      pages: newVisit ? 1 : (s.pages ?? 0) + 1,
      last: now,
      referrer: newVisit ? document.referrer : s.referrer,
      utm: newVisit ? new URLSearchParams(location.search).get("utm_campaign") ?? undefined : s.utm,
    };
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {}
}

export function getSession(element: string): SessionState {
  let s: any = {};
  try { s = JSON.parse(localStorage.getItem(KEY) ?? "{}"); } catch {}
  const doc = document.documentElement;
  const scrollPct = Math.round((window.scrollY / Math.max(doc.scrollHeight - window.innerHeight, 1)) * 100);
  const hooks = (window as any).TooltipsHelp?.hooks ?? {};
  return {
    element,
    visits: s.visits ?? 1,
    referrer: s.referrer ? safeHost(s.referrer) : undefined,
    utmCampaign: s.utm,
    device: window.innerWidth < 768 ? "mobile" : "desktop",
    pagesThisSession: s.pages ?? 1,
    scrollPct,
    // Sites supply these via window.TooltipsHelp.hooks; the script never reads cookies itself.
    knownCustomer: Boolean(hooks.knownCustomer?.()),
    cartState: hooks.cartState?.(),
  };
}

function safeHost(url: string): string | undefined {
  try { return new URL(url).hostname; } catch { return undefined; }
}
