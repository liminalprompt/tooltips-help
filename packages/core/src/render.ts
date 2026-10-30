import type { Bundle, Faq, SiteBrand, Term } from "./types.js";

/** Renderers return files; the CLI writes them to disk, the Worker stores them in KV. */
export interface OutFile { path: string; content: string; contentType: string }

export const DEFAULT_BRAND = (siteName: string): SiteBrand => ({ siteName, fontFamily: "system-ui", colors: { primary: "#2a5fd0", text: "#1c1c1a", background: "#ffffff" } });

export function customCssTemplate(note: string): string {
  return `/* ${note}\n   This file is yours. tooltips.help never overwrites it.\n   The generated stylesheet sets these variables; override any of them here:\n     --primary  --text  --bg\n   Or restyle any selector you see in the generated file. */\n\n:root {\n  /* --primary: #2a5fd0; */\n}\n`;
}

export function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}
export function esc(s: string): string {
  return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

function shell(brand: SiteBrand, opts: { title: string; cssHref: string; customHref: string; navHref: string; navLabel: string; body: string; jsonLd?: object; footer: string; script?: string }): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(opts.title)} | ${esc(brand.siteName)}</title>
${brand.faviconUrl ? `<link rel="icon" href="${esc(brand.faviconUrl)}">` : ""}
<link rel="stylesheet" href="${opts.cssHref}">
<link rel="stylesheet" href="${opts.customHref}">
${opts.jsonLd ? `<script type="application/ld+json">${JSON.stringify(opts.jsonLd)}</script>` : ""}
</head><body>
<header>${brand.logoUrl ? `<a href="/"><img src="${esc(brand.logoUrl)}" alt="${esc(brand.siteName)}"></a>` : `<a href="/">${esc(brand.siteName)}</a>`}<a href="${opts.navHref}">${esc(opts.navLabel)}</a></header>
<main>${opts.body}</main>
<footer>${opts.footer}</footer>
${opts.script ?? ""}
</body></html>`;
}

const baseCss = (brand: SiteBrand) => `
:root{--primary:${brand.colors.primary};--text:${brand.colors.text};--bg:${brand.colors.background}}
body{margin:0;font-family:${brand.fontFamily},system-ui,sans-serif;color:var(--text);background:var(--bg);line-height:1.6}
header{display:flex;align-items:center;gap:12px;padding:16px 20px;border-bottom:1px solid rgba(0,0,0,.08)}
header img{height:28px}
a{color:var(--primary)}
footer{padding:24px 20px;font-size:.85rem;opacity:.7;text-align:center}
`;

export function renderGlossaryFiles(bundle: Bundle, brand: SiteBrand, basePath: string): OutFile[] {
  const terms = bundle.terms.filter((t) => t.approved && t.glossaryPage);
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
      content: shell(brand, { title: t.term, cssHref: `${basePath}/glossary.css`, customHref: `${basePath}/custom.css`, navHref: `${basePath}/`, navLabel: "Glossary", body, footer: `${esc(brand.siteName)} glossary`,
        jsonLd: { "@context": "https://schema.org", "@type": "DefinedTerm", name: t.term, description: t.definition, inDefinedTermSet: `${basePath}/` } }),
    });
  }
  const index = `<h1>Glossary</h1><p>${terms.length} terms used across ${esc(brand.siteName)}.</p>
<ul class="index">${[...terms].sort((a, b) => a.term.localeCompare(b.term)).map((t) => `<li><a href="${termHref(t)}">${esc(t.term)}</a></li>`).join("")}</ul>`;
  files.push({ path: `${basePath}/index.html`, contentType: "text/html", content: shell(brand, { title: "Glossary", cssHref: `${basePath}/glossary.css`, customHref: `${basePath}/custom.css`, navHref: `${basePath}/`, navLabel: "Glossary", body: index, footer: `${esc(brand.siteName)} glossary` }) });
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
  const html = shell(brand, { title: opts.title, cssHref: `${opts.basePath}/help.css`, customHref: `${opts.basePath}/custom.css`, navHref: `${opts.basePath}/`, navLabel: opts.title, body: `<div data-st-help${opts.contactUrl ? ` data-contact="${esc(opts.contactUrl)}"` : ""}>${body}</div>`, jsonLd, footer: `${esc(brand.siteName)} · ${faqs.length} answers, ${terms.length} terms`, script });
  return [
    { path: `${opts.basePath}/help.css`, content: css, contentType: "text/css" },
    { path: `${opts.basePath}/index.html`, content: html, contentType: "text/html" },
  ];
}
