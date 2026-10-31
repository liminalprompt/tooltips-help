/**
 * Help-center mode. Activates when the page has [data-st-help] (the generated /help page,
 * or any element the site adds). Instant lexical results as you type, then the Worker's
 * /search for a best answer. Falls back to lexical-only if the Worker is unreachable.
 */
interface HelpFaq { id: string; question: string; answer: string; topic: string }
interface HelpTerm { id: string; term: string; aliases: string[]; definition: string; href?: string }
interface HelpBundle { title: string; contactUrl?: string; faqs: HelpFaq[]; terms: HelpTerm[] }
interface Hit { id: string; kind: "faq" | "term"; title: string; snippet: string; href?: string; score: number }

export async function mountHelp(root: HTMLElement, endpoint: string): Promise<void> {
  const input = root.querySelector<HTMLInputElement>("[data-st-q]") ?? root.querySelector<HTMLInputElement>("input[type=search]");
  const out = root.querySelector<HTMLElement>("[data-st-results]") ?? makeResults(input);
  if (!input || !out) return;
  const contact = root.dataset.contact;

  let bundle: HelpBundle;
  try { bundle = await (await fetch(`${endpoint}/help-bundle`, { credentials: "omit" })).json(); } catch { return; }
  type Doc = Hit & { _t: string };
  const docs: Doc[] = [
    ...bundle.faqs.map((f) => ({ id: f.id, kind: "faq" as const, title: f.question, snippet: f.answer, score: 0, _t: `${f.question} ${f.answer} ${f.topic}`.toLowerCase() })),
    ...bundle.terms.map((t) => ({ id: t.id, kind: "term" as const, title: t.term, snippet: t.definition, href: t.href, score: 0, _t: `${t.term} ${t.aliases.join(" ")} ${t.definition}`.toLowerCase() })),
  ];

  const lexical = (q: string): Hit[] => {
    const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
    if (!words.length) return [];
    return docs
      .map((d): Hit => {
        let s = 0;
        for (const w of words) {
          if (d.title.toLowerCase().includes(w)) s += 3;
          else if (d._t.includes(w)) s += 1;
        }
        if (d.title.toLowerCase().startsWith(q.toLowerCase())) s += 4;
        const { _t, ...hit } = d;
        return { ...hit, score: s };
      })
      .filter((d) => d.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);
  };

  let timer: number | undefined;
  let lastQ = "";
  const render = (hits: Hit[], best: string | null, pending: boolean, q: string) => {
    out.classList.toggle("on", q.length > 0);
    if (!q) return (out.innerHTML = "");
    if (!hits.length && !pending) {
      const c = safeHref(contact);
      out.innerHTML = `<div class="miss">No answer for that yet.${c ? ` <a href="${esc(c)}">Contact us</a> and we'll add it.` : ""}</div>`;
      return;
    }
    const ordered = best ? [hits.find((h) => h.id === best)!, ...hits.filter((h) => h.id !== best)].filter(Boolean) : hits;
    out.innerHTML = ordered.map((h, i) => `
      <div class="hit ${best && i === 0 ? "best" : ""}">
        <div class="k">${best && i === 0 ? "Best match · " : ""}${h.kind === "faq" ? "Question" : "Term"}</div>
        <h3>${safeHref(h.href) ? `<a href="${esc(safeHref(h.href)!)}">${esc(h.title)}</a>` : `<a href="#${esc(h.id)}">${esc(h.title)}</a>`}</h3>
        <p>${esc(h.snippet)}</p>
      </div>`).join("") + (pending ? `<div class="miss" style="opacity:.6">Checking for the best answer…</div>` : "");
  };

  input.addEventListener("input", () => {
    const q = input.value.trim();
    lastQ = q;
    const hits = lexical(q);
    render(hits, null, q.length >= 3, q);
    clearTimeout(timer);
    if (q.length < 3) return;
    timer = window.setTimeout(async () => {
      try {
        const r = await fetch(`${endpoint}/search`, {
          method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit",
          body: JSON.stringify({ q, candidates: hits.map((h) => h.id) }),
        });
        if (!r.ok) throw new Error();
        const d = (await r.json()) as { best: string | null; results: Hit[] };
        if (lastQ !== q) return;
        const merged = d.results?.length ? d.results : hits;
        render(merged, d.best, false, q);
      } catch {
        if (lastQ === q) render(hits, null, false, q);
      }
    }, 350);
  });
  root.addEventListener("click", (e) => {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>(".hit a[href^='#']");
    if (!a) return;
    const el = document.getElementById(a.getAttribute("href")!.slice(1));
    if (el && "open" in el) (el as HTMLDetailsElement).open = true;
  });
}

function makeResults(input: HTMLInputElement | null): HTMLElement | null {
  if (!input) return null;
  const d = document.createElement("div");
  d.className = "results";
  d.setAttribute("data-st-results", "");
  input.insertAdjacentElement("afterend", d);
  return d;
}
/** Only http(s), mailto, and same-document or relative URLs may become links; anything else (javascript:, data:) is dropped. */
function safeHref(u: string | undefined): string | undefined {
  if (!u) return undefined;
  const t = u.trim();
  if (/^(https?:|mailto:)/i.test(t) || /^[/#?.]/.test(t) || !/^[a-z][a-z0-9+.-]*:/i.test(t)) return t;
  return undefined;
}
function esc(s: string): string { return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!); }
