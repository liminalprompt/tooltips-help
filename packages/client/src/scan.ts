import type { ClientBundle, ClientTerm } from "./types.js";

const SKIP = new Set(["SCRIPT", "STYLE", "A", "BUTTON", "CODE", "PRE", "H1", "H2", "H3", "INPUT", "TEXTAREA", "SELECT", "LABEL"]);

/**
 * Walk text nodes, wrap the first occurrence of each top-scored term in a trigger.
 * Mirrors core/ranking.pickTermsForPage so server and client agree on what gets a tooltip.
 */
export function scanAndWrap(root: Element, bundle: ClientBundle): HTMLElement[] {
  const pageText = (root.textContent ?? "").toLowerCase();
  const candidates = bundle.terms
    .filter((t) => [t.term, ...t.aliases].some((a) => pageText.includes(a.toLowerCase())))
    .sort((a, b) => b.score - a.score)
    .slice(0, bundle.perPageCap);

  const triggers: HTMLElement[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      const p = n.parentElement;
      if (!p || SKIP.has(p.tagName) || p.closest("[data-st-skip],[data-st-term]")) return NodeFilter.FILTER_REJECT;
      return n.nodeValue && n.nodeValue.trim().length > 2 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });

  const done = new Set<string>();
  const nodes: Text[] = [];
  let n: Node | null;
  while ((n = walker.nextNode())) nodes.push(n as Text);

  for (const node of nodes) {
    for (const t of candidates) {
      if (done.has(t.id)) continue;
      const re = new RegExp(`\\b(${[t.term, ...t.aliases].map(esc).join("|")})\\b`, "i");
      const m = re.exec(node.nodeValue ?? "");
      if (!m) continue;
      const span = wrap(node, m.index, m[0].length, t);
      triggers.push(span);
      done.add(t.id);
      break;
    }
  }
  return triggers;
}

function wrap(node: Text, start: number, len: number, t: ClientTerm): HTMLElement {
  const after = node.splitText(start);
  after.splitText(len);
  const span = document.createElement("span");
  span.className = "st-term";
  span.dataset.stTerm = t.id;
  span.tabIndex = 0;
  span.setAttribute("role", "button");
  span.setAttribute("aria-expanded", "false");
  span.setAttribute("aria-describedby", `st-tip-${t.id}`);
  span.textContent = after.nodeValue;
  after.replaceWith(span);
  return span;
}

function esc(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
