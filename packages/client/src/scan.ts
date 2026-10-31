import type { ClientBundle, ClientTerm } from "./types.js";

let wrapCount = 0;
const SKIP = new Set(["SCRIPT", "STYLE", "A", "BUTTON", "CODE", "PRE", "H1", "H2", "H3", "INPUT", "TEXTAREA", "SELECT", "LABEL"]);

/**
 * Walk text nodes and wrap mentions of the top-scored terms in triggers.
 * Per term: "first" wraps the first mention on the page, "all" wraps every mention.
 * Terms excluded for this path are skipped. Mirrors core/ranking.pickTermsForPage.
 */
export function scanAndWrap(root: Element, bundle: ClientBundle, path = location.pathname): HTMLElement[] {
  const pageText = (root.textContent ?? "").toLowerCase();
  const candidates = bundle.terms
    .filter((t) => !(t.excludePaths ?? []).some((p) => pathMatches(path, p)))
    .filter((t) => [t.term, ...t.aliases].some((a) => pageText.includes(a.toLowerCase())))
    .sort((a, b) => b.score - a.score)
    .slice(0, bundle.perPageCap);
  const mode = (t: ClientTerm) => t.mentions ?? bundle.mentions ?? "first";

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

  for (let node of nodes) {
    let wrappedHere = false;
    for (const t of candidates) {
      if (mode(t) === "first" && done.has(t.id)) continue;
      const re = new RegExp(`\\b(${[t.term, ...t.aliases].map(esc).join("|")})\\b`, "i");
      const m = re.exec(node.nodeValue ?? "");
      if (!m) continue;
      const { span, rest } = wrap(node, m.index, m[0].length, t);
      triggers.push(span);
      done.add(t.id);
      wrappedHere = true;
      // Keep scanning the remainder of this text node for "all" mode and other terms.
      if (rest && rest.nodeValue && rest.nodeValue.trim().length > 2) nodes.push(rest);
      break;
    }
    if (wrappedHere) continue;
  }
  return triggers;
}

function wrap(node: Text, start: number, len: number, t: ClientTerm): { span: HTMLElement; rest: Text | null } {
  const after = node.splitText(start);
  const rest = after.splitText(len);
  const span = document.createElement("span");
  span.className = "st-term";
  span.dataset.stTerm = t.id;
  span.tabIndex = 0;
  span.setAttribute("role", "button");
  span.setAttribute("aria-expanded", "false");
  span.setAttribute("aria-describedby", `st-tip-${t.id}-${++wrapCount}`);
  span.dataset.stN = String(wrapCount);
  span.textContent = after.nodeValue;
  after.replaceWith(span);
  return { span, rest };
}

function esc(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Site-wide guard: true when no tooltip should appear on this page at all. */
export function pageExcluded(bundle: ClientBundle, path = location.pathname, doc: Document = document): boolean {
  if ((bundle.excludePaths ?? []).some((p) => pathMatches(path, p))) return true;
  if (bundle.skipSensitivePages !== false && doc.querySelector('input[type=password],input[autocomplete^="cc-"],input[name*="card" i][name*="number" i]')) return true;
  return false;
}

export function pathMatches(path: string, pattern: string): boolean {
  if (!pattern.includes("*")) return path.replace(/\/$/, "") === pattern.replace(/\/$/, "");
  const re = new RegExp("^" + pattern.split("*").map(esc).join(".*") + "$");
  return re.test(path);
}
