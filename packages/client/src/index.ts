import type { ClientBundle, Decision } from "./types.js";
import { initSession, getSession } from "./session.js";
import { scanAndWrap, pageExcluded } from "./scan.js";
import { attachTooltip, BASE_CSS } from "./tooltip.js";
import { mountHelp } from "./help.js";

/**
 * Drop-in:
 *   <script src="/tooltips-help.js" data-endpoint="https://tooltips-help.you.workers.dev" defer></script>
 *
 * Optional hooks the site can set before load:
 *   window.TooltipsHelp = { hooks: { knownCustomer: () => bool, cartState: () => "abandoned" } }
 *
 * The script fetches the reviewed bundle from the Worker, wraps top-scored terms on the page,
 * and asks the Worker which variant to show when a tooltip opens. Default text shows instantly.
 */
(async function main() {
  const script = document.currentScript as HTMLScriptElement | null;
  const endpoint = (script?.dataset.endpoint ?? "").replace(/\/$/, "");
  if (!endpoint) return console.warn("[tooltips-help] data-endpoint missing");

  initSession();
  const style = document.createElement("style");
  // Strict Content Security Policy: reuse the nonce the page gave our script tag, if any.
  const nonce = script?.nonce || script?.getAttribute("nonce");
  if (nonce) style.setAttribute("nonce", nonce);
  style.textContent = BASE_CSS;
  document.head.append(style);

  // Help-center mode: the generated /help page, or any element the site marks.
  const helpRoot = document.querySelector<HTMLElement>("[data-st-help]");
  if (helpRoot) mountHelp(helpRoot, endpoint);

  let bundle: ClientBundle;
  try {
    bundle = await (await fetch(`${endpoint}/bundle`, { credentials: "omit" })).json();
  } catch (e) {
    return console.warn("[tooltips-help] bundle fetch failed", e);
  }

  // Site-wide exclusions (cart, checkout, account) and pages with payment or password fields.
  if (pageExcluded(bundle)) return;

  const root = document.querySelector("main") ?? document.body;
  const triggers = scanAndWrap(root, bundle);
  const cache = new Map<string, Promise<Decision | null>>();

  for (const trig of triggers) {
    const term = bundle.terms.find((t) => t.id === trig.dataset.stTerm)!;
    const decide = () => {
      if (!cache.has(term.id)) {
        cache.set(term.id, fetch(`${endpoint}/decide`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...getSession(term.id), path: location.pathname }),
          credentials: "omit",
        }).then((r) => (r.ok ? r.json() : null)).catch(() => null));
      }
      return cache.get(term.id)!;
    };
    const href = bundle.glossaryBase && term.slug ? `${bundle.glossaryBase}/${term.slug}.html` : undefined;
    attachTooltip(trig, term, decide, href);
  }

  // Feedback: dwell and click-through, batched, sent to the user's own Worker only.
  const events: unknown[] = [];
  const flush = () => {
    if (!events.length) return;
    navigator.sendBeacon?.(`${endpoint}/events`, JSON.stringify(events.splice(0)));
  };
  const path = location.pathname;
  root.addEventListener("st:dismiss", (e) => events.push({ type: "dismiss", ...(e as CustomEvent).detail, path, t: Date.now() }));
  root.addEventListener("st:click", (e) => events.push({ type: "click", ...(e as CustomEvent).detail, path, t: Date.now() }));
  addEventListener("pagehide", flush);
  setInterval(flush, 15_000);
})();
