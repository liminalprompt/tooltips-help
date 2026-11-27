import { computePosition, flip, shift, offset, arrow, autoUpdate } from "@floating-ui/dom";
import type { ClientTerm, Decision } from "./types.js";

/**
 * Headless tooltip on Floating UI with the WAI-ARIA tooltip pattern.
 * Renders the default definition instantly, swaps in the decided variant when it arrives.
 *
 * Input modes:
 *   mouse     hover opens; leaving closes after a short grace period, so the pointer can cross
 *             the gap to the bubble (and its link) without threading a perfect path
 *   keyboard  focus opens, blur or Escape closes
 *   touch     tap toggles, tapping anywhere else closes; the tooltip stays open while
 *             the finger is on it so the term link is tappable
 */
const TOUCH = matchMedia("(hover: none), (pointer: coarse)").matches;
let openTip: (() => void) | null = null;
if (TOUCH) {
  document.addEventListener("pointerdown", (e) => {
    const t = e.target as HTMLElement;
    if (!t.closest(".st-tip, .st-term")) openTip?.();
  }, { passive: true });
}
export function attachTooltip(trigger: HTMLElement, term: ClientTerm, decide: () => Promise<Decision | null>, glossaryHref?: string) {
  const tip = document.createElement("div");
  tip.className = "st-tip";
  tip.id = trigger.getAttribute("aria-describedby") ?? `st-tip-${term.id}`;
  tip.hidden = true;
  // Text-only: a true tooltip that describes the word. With a link inside: a disclosure panel
  // the button controls, since role=tooltip must not contain interactive content.
  if (glossaryHref) {
    tip.setAttribute("role", "group");
    tip.setAttribute("aria-label", term.term);
    trigger.removeAttribute("aria-describedby");
    trigger.setAttribute("aria-controls", tip.id);
  } else {
    tip.setAttribute("role", "tooltip");
  }
  // Header line names the term. When a glossary page exists it is the link, so the link text is
  // the term itself rather than a repeated "Learn more" (WCAG 2.4.4, and better for anyone scanning links).
  const head = document.createElement(glossaryHref ? "a" : "strong");
  head.className = "st-head";
  head.textContent = term.term;
  if (glossaryHref) {
    (head as HTMLAnchorElement).href = glossaryHref;
    head.setAttribute("aria-label", `${term.term}, full definition`);
    head.classList.add("st-more");
    head.insertAdjacentHTML("beforeend", '<span aria-hidden="true"> ↗</span>');
  }
  const text = document.createElement("span");
  text.className = "st-text";
  text.textContent = term.definition;
  tip.append(head, text);
  const arrowEl = document.createElement("div");
  arrowEl.className = "st-arrow";
  tip.append(arrowEl);
  trigger.insertAdjacentElement("afterend", tip);

  let cleanup: (() => void) | null = null;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let decided = false;
  let suppressed = false;
  let shownAt = 0;

  const show = async () => {
    if (!tip.hidden || suppressed) return;
    if (TOUCH) { openTip?.(); openTip = hide; }
    tip.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    shownAt = performance.now();
    cleanup = autoUpdate(trigger, tip, async () => {
      const { x, y, placement, middlewareData } = await computePosition(trigger, tip, {
        strategy: "fixed",
        placement: "top",
        middleware: [offset(8), flip(), shift({ padding: 8 }), arrow({ element: arrowEl })],
      });
      Object.assign(tip.style, { left: `${x}px`, top: `${y}px` });
      const side = placement.split("-")[0];
      const a = middlewareData.arrow;
      Object.assign(arrowEl.style, {
        left: a?.x != null ? `${a.x}px` : "",
        top: a?.y != null ? `${a.y}px` : "",
        [{ top: "bottom", bottom: "top", left: "right", right: "left" }[side]!]: "-4px",
      });
    });
    if (!decided) {
      decided = true;
      const d = await decide();
      if (d && !d.show) { suppressed = true; hide(); return; }
      if (d?.text) text.textContent = d.text;
      tip.dataset.framing = d?.framing ?? "plain";
      tip.dataset.source = d?.source ?? "default";
    }
  };
  const hide = () => {
    clearTimeout(closeTimer);
    if (!tip.hidden) {
      const dwell = Math.round(performance.now() - shownAt);
      trigger.dispatchEvent(new CustomEvent("st:dismiss", { bubbles: true, detail: { term: term.id, dwell, framing: tip.dataset.framing } }));
    }
    tip.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    cleanup?.();
    cleanup = null;
    if (openTip === hide) openTip = null;
  };

  if (TOUCH) {
    // Tap toggles. No hover events on touch devices, and blur would close it before the term link is reachable.
    trigger.addEventListener("click", (e) => { e.preventDefault(); tip.hidden ? show() : hide(); });
    trigger.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); tip.hidden ? show() : hide(); } });
  } else {
    // Pointer: leaving the word or the bubble starts a short timer; entering either cancels it.
    // Closing on mouseleave alone made the bubble's link nearly unreachable, since any wobble
    // while crossing the 8px gap closed it. The bubble also has an invisible margin (see CSS).
    const GRACE_MS = 400;
    const cancelClose = () => { clearTimeout(closeTimer); closeTimer = undefined; };
    const scheduleClose = () => { cancelClose(); closeTimer = setTimeout(hide, GRACE_MS); };
    trigger.addEventListener("mouseenter", () => { cancelClose(); void show(); });
    trigger.addEventListener("focus", () => { if (!squelchFocus) show(); });
    trigger.addEventListener("mouseleave", (e) => { if (!tip.contains(e.relatedTarget as Node)) scheduleClose(); });
    tip.addEventListener("mouseenter", cancelClose);
    tip.addEventListener("mouseleave", (e) => { if (e.relatedTarget !== trigger) scheduleClose(); });
    // Keyboard: Tab from the word moves into the tooltip link; leaving both closes.
    const onFocusOut = (e: FocusEvent) => { const to = e.relatedTarget as Node | null; if (to && (to === trigger || tip.contains(to))) return; hide(); };
    trigger.addEventListener("focusout", onFocusOut);
    tip.addEventListener("focusout", onFocusOut);
  }
  // Escape anywhere in the word or tooltip closes and returns focus to the word.
  // Returning focus to the word would reopen it through the focus handler, so squelch that once.
  let squelchFocus = false;
  const onEsc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); squelchFocus = true; trigger.focus(); squelchFocus = false; hide(); } };
  trigger.addEventListener("keydown", onEsc);
  tip.addEventListener("keydown", onEsc);
  tip.addEventListener("click", (e) => {
    if ((e.target as HTMLElement).closest(".st-more")) trigger.dispatchEvent(new CustomEvent("st:click", { bubbles: true, detail: { term: term.id, framing: tip.dataset.framing } }));
  });
}

export const BASE_CSS = `
.st-term{text-decoration:underline dotted;text-underline-offset:3px;cursor:help}
.st-tip{box-sizing:border-box;position:fixed;top:0;left:0;max-width:min(300px,calc(100vw - 24px));padding:10px 12px;border-radius:8px;background:#1a1a1a;color:#fff;font-size:13px;line-height:1.5;z-index:9999;pointer-events:auto;isolation:isolate}
@media (hover:none){.st-term{text-decoration-style:solid;text-decoration-thickness:1px;-webkit-tap-highlight-color:transparent}.st-tip{font-size:14px;padding:12px 14px}a.st-head{padding:4px 0;display:inline-block}}
.st-tip[hidden]{display:none}
.st-tip::before{content:"";position:absolute;inset:-12px;z-index:-1}
.st-head{display:block;font-weight:600;margin-bottom:4px;color:#fff}
a.st-head{color:#9fd1ff;text-decoration:none}
a.st-head:hover,a.st-head:focus-visible{text-decoration:underline}
.st-text{display:block}
.st-arrow{position:absolute;width:8px;height:8px;background:inherit;transform:rotate(45deg)}
`;
