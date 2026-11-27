import type { Bundle, Faq, SiteBrand, Term } from "./types.js";

/** Renderers return files; the CLI writes them to disk, the Worker stores them in KV. */
export interface OutFile { path: string; content: string; contentType: string }

export const DEFAULT_BRAND = (siteName: string): SiteBrand => ({ siteName, fontFamily: "system-ui", colors: { primary: "#2a5fd0", text: "#1c1c1a", background: "#ffffff" } });

export function customCssTemplate(note: string): string {
  return `/* ${note}\n   This file is yours. tooltips.help never overwrites it.\n   The generated stylesheet sets these variables; override any of them here:\n     --primary  --text  --bg\n   Or restyle any selector you see in the generated file. */\n\n:root {\n  /* --primary: #2a5fd0; */\n}\n`;
}

/** Short cache-busting tag from the bundle's publish time, so a republish is seen at once despite the 5-minute page cache. */
export function assetVersion(bundle: Bundle): string {
  return `?v=${Date.parse(bundle.generatedAt || "") || Date.now()}`;
}

export function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}
export function esc(s: string): string {
  return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

/** A header link; `current` marks the page being rendered so the nav can show where you are. */
export interface NavLink { href: string; label: string; current?: boolean }

function shell(brand: SiteBrand, opts: { title: string; cssHref: string; customHref: string; homeHref: string; nav: NavLink[]; body: string; jsonLd?: object; footer: string; script?: string; mdHref?: string }): string {
  const home = brand.logoUrl ? `<img src="${esc(brand.logoUrl)}" alt="${esc(brand.siteName)}">` : esc(brand.siteName);
  const nav = opts.nav.map((l) => `<a href="${esc(l.href)}"${l.current ? ' aria-current="page"' : ""}>${esc(l.label)}</a>`).join("");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(opts.title)} | ${esc(brand.siteName)}</title>
${brand.faviconUrl ? `<link rel="icon" href="${esc(brand.faviconUrl)}">` : ""}
${opts.mdHref ? `<link rel="alternate" type="text/markdown" href="${opts.mdHref}" title="Markdown version">` : ""}
<link rel="stylesheet" href="${opts.cssHref}">
<link rel="stylesheet" href="${opts.customHref}">
${opts.jsonLd ? `<script type="application/ld+json">${JSON.stringify(opts.jsonLd)}</script>` : ""}
</head><body>
<header><a class="home" href="${esc(opts.homeHref)}" title="Back to ${esc(brand.siteName)}">${home}</a><nav aria-label="Help pages">${nav}</nav></header>
<main>${opts.body}</main>
<footer>${opts.footer}</footer>
${opts.script ?? ""}
</body></html>`;
}

const baseCss = (brand: SiteBrand) => `
:root{--primary:${brand.colors.primary};--text:${brand.colors.text};--bg:${brand.colors.background}}
body{margin:0;font-family:${brand.fontFamily},system-ui,sans-serif;color:var(--text);background:var(--bg);line-height:1.6}
header{display:flex;align-items:center;gap:24px;padding:16px 20px;border-bottom:1px solid rgba(0,0,0,.08)}
header .home{display:inline-flex;align-items:center;font-weight:600;text-decoration:none;color:var(--text)}
header img{height:28px;display:block}
header nav{display:flex;gap:18px;margin-left:auto;font-size:.95rem}
header nav a{text-decoration:none;color:var(--text);opacity:.75;padding:4px 0;border-bottom:2px solid transparent}
header nav a:hover{opacity:1}
header nav a[aria-current]{opacity:1;border-bottom-color:var(--primary)}
a{color:var(--primary)}
footer{padding:24px 20px;font-size:.85rem;opacity:.7;text-align:center}
`;

export function renderGlossaryFiles(bundle: Bundle, brand: SiteBrand, basePath: string, opts: { helpBase?: string; helpTitle?: string } = {}): OutFile[] {
  const terms = bundle.terms.filter((t) => t.approved && t.glossaryPage);
  const homeHref = bundle.siteUrl ?? "/";
  const v = assetVersion(bundle);
  const nav: NavLink[] = [
    ...(opts.helpBase ? [{ href: `${opts.helpBase}/`, label: opts.helpTitle ?? "Help center" }] : []),
    { href: `${basePath}/`, label: "Glossary", current: true },
  ];
  const css = baseCss(brand) + `
main{max-width:720px;margin:0 auto;padding:48px 20px}
h1{font-size:2rem;margin:0 0 .5rem}
.def{font-size:1.15rem}
.faq{margin-top:2rem}
.faq h3{margin-bottom:.25rem}
ul.index{list-style:none;padding:0;columns:2;gap:24px}
ul.index li{margin:0 0 8px}
`;
  const files: OutFile[] = [{ path: `${basePath}/glossary.css`, content: css, contentType: "text/css" }];
  const termHref = (t: Term) => `${basePath}/${slugify(t.term)}.html`;
  for (const t of terms) {
    const faqs = bundle.faqs.filter((f) => t.relatedFaqIds.includes(f.id));
    const body = `<h1>${esc(t.term)}</h1>
<p class="def">${esc(t.definition)}</p>
${t.aliases.length ? `<p><small>Also: ${t.aliases.map(esc).join(", ")}</small></p>` : ""}
${faqs.length ? `<section class="faq"><h2>Related questions</h2>${faqs.map((f) => `<h3>${esc(f.question)}</h3><p>${esc(f.answer)}</p>`).join("")}</section>` : ""}`;
    files.push({
      path: termHref(t), contentType: "text/html",
      content: shell(brand, { title: t.term, cssHref: `${basePath}/glossary.css${v}`, customHref: `${basePath}/custom.css${v}`, homeHref, nav, body, footer: `${esc(brand.siteName)} glossary`, mdHref: `${basePath}/${slugify(t.term)}.md`,
        jsonLd: { "@context": "https://schema.org", "@type": "DefinedTerm", name: t.term, description: t.definition, inDefinedTermSet: `${basePath}/` } }),
    });
  }
  const index = `<h1>Glossary</h1><p>${terms.length} terms used across ${esc(brand.siteName)}.</p>
<ul class="index">${[...terms].sort((a, b) => a.term.localeCompare(b.term)).map((t) => `<li><a href="${termHref(t)}">${esc(t.term)}</a></li>`).join("")}</ul>`;
  files.push({ path: `${basePath}/index.html`, contentType: "text/html", content: shell(brand, { title: "Glossary", cssHref: `${basePath}/glossary.css${v}`, customHref: `${basePath}/custom.css${v}`, homeHref, nav, body: index, footer: `${esc(brand.siteName)} glossary`, mdHref: `${basePath}/index.md` }) });
  return files;
}

export function renderHelpFiles(bundle: Bundle, brand: SiteBrand, opts: { basePath: string; title: string; contactUrl?: string; glossaryBase?: string; scriptSrc?: string; endpoint?: string }): OutFile[] {
  const faqs = bundle.faqs.filter((f) => f.approved);
  const terms = bundle.terms.filter((t) => t.approved).sort((a, b) => a.term.localeCompare(b.term));
  const topics = new Map<string, Faq[]>();
  for (const f of faqs) topics.set(f.topic || "General", [...(topics.get(f.topic || "General") ?? []), f]);
  const css = baseCss(brand) + `
main{max-width:820px;margin:0 auto;padding:40px 20px}
h1{font-size:2rem;margin:0 0 16px}
h2{font-size:1.25rem;margin:40px 0 12px}
.search{position:relative;margin:0 0 24px}
.search input{width:100%;box-sizing:border-box;font:inherit;font-size:1.1rem;padding:14px 16px;border:1px solid rgba(0,0,0,.2);border-radius:10px;background:#fff;color:var(--text)}
.results{display:none;margin-top:10px;border:1px solid rgba(0,0,0,.1);border-radius:10px;background:#fff;overflow:hidden}
.results.on{display:block}
.hit{padding:12px 16px;border-top:1px solid rgba(0,0,0,.06)}
.hit:first-child{border-top:none}
.hit.best{background:rgba(0,0,0,.03)}
.hit .k{font-size:.75rem;text-transform:uppercase;letter-spacing:.04em;opacity:.6}
.hit h3{margin:2px 0 4px;font-size:1rem}
.hit p{margin:0;font-size:.95rem}
.miss{padding:14px 16px;font-size:.95rem}
details{border-top:1px solid rgba(0,0,0,.08);padding:12px 0}
summary{cursor:pointer;font-weight:500}
details p{margin:8px 0 0}
.topics{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 8px}
.topics a{font-size:.9rem;padding:4px 10px;border:1px solid rgba(0,0,0,.15);border-radius:999px;text-decoration:none;color:var(--text)}
ul.az{list-style:none;padding:0;columns:3;gap:24px}
ul.az li{margin:0 0 6px}
@media (max-width:600px){ul.az{columns:2}}
`;
  const termHref = (t: Term) => (t.glossaryPage && opts.glossaryBase ? `${opts.glossaryBase}/${slugify(t.term)}.html` : `#${t.id}`);
  const body = `<h1>${esc(opts.title)}</h1>
<form class="search" role="search" onsubmit="return false">
  <input type="search" name="q" placeholder="Search questions and terms" aria-label="Search help" autocomplete="off" data-st-q>
  <div class="results" data-st-results aria-live="polite"></div>
</form>
<nav class="topics">${[...topics.keys()].map((t) => `<a href="#topic-${slugify(t)}">${esc(t)}</a>`).join("")}<a href="#glossary">Glossary</a></nav>
${[...topics.entries()].map(([topic, fs]) => `<section id="topic-${slugify(topic)}"><h2>${esc(topic)}</h2>${fs.map((f) => `<details id="${f.id}"><summary>${esc(f.question)}</summary><p>${esc(f.answer)}</p></details>`).join("")}</section>`).join("")}
<h2 id="glossary">Glossary</h2>
<ul class="az">${terms.map((t) => `<li id="${t.id}"><a href="${termHref(t)}">${esc(t.term)}</a></li>`).join("")}</ul>`;
  const jsonLd = { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faqs.slice(0, 50).map((f) => ({ "@type": "Question", name: f.question, acceptedAnswer: { "@type": "Answer", text: f.answer } })) };
  const script = opts.scriptSrc ? `<script src="${esc(opts.scriptSrc)}"${opts.endpoint ? ` data-endpoint="${esc(opts.endpoint)}"` : ""} defer></script>` : `<!-- add: <script src="/tooltips-help.js" data-endpoint="https://<worker>" defer></script> -->`;
  const nav: NavLink[] = [
    { href: `${opts.basePath}/`, label: opts.title, current: true },
    ...(opts.glossaryBase ? [{ href: `${opts.glossaryBase}/`, label: "Glossary" }] : []),
  ];
  const v = assetVersion(bundle);
  const html = shell(brand, { title: opts.title, cssHref: `${opts.basePath}/help.css${v}`, customHref: `${opts.basePath}/custom.css${v}`, homeHref: bundle.siteUrl ?? "/", nav, mdHref: `${opts.basePath}/index.md`, body: `<div data-st-help${opts.contactUrl ? ` data-contact="${esc(opts.contactUrl)}"` : ""}>${body}</div>`, jsonLd, footer: `${esc(brand.siteName)} · ${faqs.length} answers, ${terms.length} terms`, script });
  return [
    { path: `${opts.basePath}/help.css`, content: css, contentType: "text/css" },
    { path: `${opts.basePath}/index.html`, content: html, contentType: "text/html" },
  ];
}

/**
 * Files for AI assistants and crawlers. All plain text, all derived from the reviewed deck.
 *   /llms.txt           short index with one-line descriptions (llmstxt.org convention)
 *   /llms-full.txt      the whole deck inline
 *   /glossary.json      machine feed of terms and FAQs
 *   <help>/index.md     Markdown twin of the help center
 *   <glossary>/index.md, <glossary>/<slug>.md   Markdown twins of glossary pages
 */
export function renderAgentFiles(bundle: Bundle, opts: { origin: string; siteUrl?: string; helpBase?: string; glossaryBase?: string; summary?: string }): OutFile[] {
  const terms = bundle.terms.filter((t) => t.approved).sort((a, b) => a.term.localeCompare(b.term));
  const faqs = bundle.faqs.filter((f) => f.approved);
  const O = opts.origin.replace(/\/$/, "");
  const gl = opts.glossaryBase, hp = opts.helpBase;
  const files: OutFile[] = [];
  const md = (s: string) => s.replace(/\r/g, "");
  const summary = opts.summary?.trim() || `Definitions of terms used on ${bundle.siteName} and answers to common questions, written and reviewed by the business.`;

  const index: string[] = [`# ${bundle.siteName}`, "", `> ${summary}`, ""];
  if (opts.siteUrl) index.push(`Site: ${opts.siteUrl}`, "");
  index.push("## Everything in one file", "", `- [Full glossary and FAQ](${O}/llms-full.txt): every definition and answer in plain text`, `- [JSON feed](${O}/glossary.json): the same content as structured data`, "");
  if (hp && faqs.length) {
    index.push("## Common questions", "", `- [Help center](${O}${hp}/index.md): ${faqs.length} questions with answers`);
    for (const f of faqs.slice(0, 25)) index.push(`- [${f.question}](${O}${hp}/index.md#${f.id}): ${trunc(f.answer, 140)}`);
    index.push("");
  }
  if (gl && terms.length) {
    index.push("## Glossary", "", `- [All terms](${O}${gl}/index.md): ${terms.length} terms`);
    for (const t of terms.filter((t) => t.glossaryPage).slice(0, 60)) index.push(`- [${t.term}](${O}${gl}/${slugify(t.term)}.md): ${trunc(t.definition, 140)}`);
    index.push("");
  }
  files.push({ path: "/llms.txt", contentType: "text/plain", content: md(index.join("\n")) });

  const full: string[] = [`# ${bundle.siteName}`, "", summary, "", `Published ${bundle.generatedAt.slice(0, 10)}. Source: ${O}/llms.txt`, ""];
  if (faqs.length) {
    full.push("## Questions and answers", "");
    const topics = new Map<string, Faq[]>();
    for (const f of faqs) topics.set(f.topic || "General", [...(topics.get(f.topic || "General") ?? []), f]);
    for (const [topic, fs] of topics) { full.push(`### ${topic}`, ""); for (const f of fs) full.push(`**${f.question}**`, "", f.answer, ""); }
  }
  if (terms.length) {
    full.push("## Glossary", "");
    for (const t of terms) full.push(`### ${t.term}`, "", t.definition, ...(t.aliases.length ? ["", `Also called: ${t.aliases.join(", ")}`] : []), "");
  }
  files.push({ path: "/llms-full.txt", contentType: "text/plain", content: md(full.join("\n")) });

  files.push({ path: "/glossary.json", contentType: "application/json", content: JSON.stringify({
    site: bundle.siteName, url: opts.siteUrl, generatedAt: bundle.generatedAt, source: `${O}/llms.txt`,
    terms: terms.map((t) => ({ id: t.id, term: t.term, aliases: t.aliases, definition: t.definition, page: t.glossaryPage && gl ? `${O}${gl}/${slugify(t.term)}.html` : undefined })),
    faqs: faqs.map((f) => ({ id: f.id, question: f.question, answer: f.answer, topic: f.topic, sources: f.sourceUrls })),
  }, null, 2) });

  if (hp) {
    const h: string[] = [`# ${bundle.help?.title ?? "Help center"} · ${bundle.siteName}`, "", summary, ""];
    const topics = new Map<string, Faq[]>();
    for (const f of faqs) topics.set(f.topic || "General", [...(topics.get(f.topic || "General") ?? []), f]);
    for (const [topic, fs] of topics) { h.push(`## ${topic}`, ""); for (const f of fs) h.push(`### ${f.question} {#${f.id}}`, "", f.answer, ""); }
    if (gl && terms.length) { h.push("## Glossary", ""); for (const t of terms) h.push(`- [${t.term}](${O}${gl}/${slugify(t.term)}.md)`); h.push(""); }
    files.push({ path: `${hp}/index.md`, contentType: "text/markdown", content: md(h.join("\n")) });
  }
  if (gl) {
    files.push({ path: `${gl}/index.md`, contentType: "text/markdown", content: md([`# Glossary · ${bundle.siteName}`, "", ...terms.map((t) => `- [${t.term}](${O}${gl}/${slugify(t.term)}.md): ${trunc(t.definition, 160)}`), ""].join("\n")) });
    for (const t of terms.filter((t) => t.glossaryPage)) {
      const rel = bundle.faqs.filter((f) => f.approved && t.relatedFaqIds.includes(f.id));
      files.push({ path: `${gl}/${slugify(t.term)}.md`, contentType: "text/markdown", content: md([`# ${t.term}`, "", t.definition, ...(t.aliases.length ? ["", `Also called: ${t.aliases.join(", ")}`] : []), ...(rel.length ? ["", "## Related questions", "", ...rel.flatMap((f) => [`**${f.question}**`, "", f.answer, ""])] : []), "", `Part of the ${bundle.siteName} glossary: ${O}${gl}/index.md`, ""].join("\n")) });
    }
  }
  return files;
}

/** robots.txt lines the owner can paste. Content signals follow the "Content-Signal" convention; unset keys are omitted. */
export function robotsSnippet(origin: string, signals: { search: string; aiInput: string; aiTrain: string }): string {
  const parts: string[] = [];
  if (signals.search !== "unset") parts.push(`search=${signals.search}`);
  if (signals.aiInput !== "unset") parts.push(`ai-input=${signals.aiInput}`);
  if (signals.aiTrain !== "unset") parts.push(`ai-train=${signals.aiTrain}`);
  const lines = ["# Added for tooltips.help: where assistants can read this site's glossary and answers", `# llms.txt: ${origin.replace(/\/$/, "")}/llms.txt`];
  if (parts.length) lines.push(`Content-Signal: ${parts.join(", ")}`);
  lines.push("User-agent: *", "Allow: /");
  return lines.join("\n") + "\n";
}

function trunc(s: string, n: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t;
}
