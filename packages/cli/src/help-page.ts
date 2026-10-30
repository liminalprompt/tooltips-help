import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { Bundle, SiteBrand, Term } from "@tooltips-help/core";

/**
 * Static help center: search box, FAQs grouped by topic, A to Z glossary.
 * Works with no JavaScript. The client script, when present, wires the search box
 * to instant lexical results and the Worker's /search for a best answer.
 */
export function renderHelpPage(bundle: Bundle, brand: SiteBrand, opts: { basePath: string; outDir: string; title: string; contactUrl?: string; endpoint?: string; glossaryBase?: string }): void {
  mkdirSync(opts.outDir, { recursive: true });
  const faqs = bundle.faqs.filter((f) => f.approved);
  const terms = bundle.terms.filter((t) => t.approved).sort((a, b) => a.term.localeCompare(b.term));
  const topics = new Map<string, typeof faqs>();
  for (const f of faqs) topics.set(f.topic || "General", [...(topics.get(f.topic || "General") ?? []), f]);

  const css = `
:root{--primary:${brand.colors.primary};--text:${brand.colors.text};--bg:${brand.colors.background}}
body{margin:0;font-family:${brand.fontFamily},system-ui,sans-serif;color:var(--text);background:var(--bg);line-height:1.6}
header{display:flex;align-items:center;gap:12px;padding:16px 20px;border-bottom:1px solid rgba(0,0,0,.08)}
header img{height:28px}
main{max-width:820px;margin:0 auto;padding:40px 20px}
h1{font-size:2rem;margin:0 0 16px}
h2{font-size:1.25rem;margin:40px 0 12px}
a{color:var(--primary)}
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
footer{padding:24px 20px;font-size:.85rem;opacity:.7;text-align:center}
@media (max-width:600px){ul.az{columns:2}}
`;
  writeFileSync(join(opts.outDir, "help.css"), css);
  ensureCustomCss(opts.outDir, "Help center styles.");

  const faqHtml = [...topics.entries()].map(([topic, fs]) => `
<section id="topic-${slugify(topic)}">
<h2>${esc(topic)}</h2>
${fs.map((f) => `<details id="${f.id}"><summary>${esc(f.question)}</summary><p>${esc(f.answer)}</p></details>`).join("\n")}
</section>`).join("\n");

  const termHref = (t: Term) => (t.glossaryPage && opts.glossaryBase ? `${opts.glossaryBase}/${slugify(t.term)}.html` : `#${t.id}`);
  const termsHtml = `<ul class="az">${terms.map((t) => `<li id="${t.id}"><a href="${termHref(t)}">${esc(t.term)}</a></li>`).join("")}</ul>`;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.slice(0, 50).map((f) => ({ "@type": "Question", name: f.question, acceptedAnswer: { "@type": "Answer", text: f.answer } })),
  };

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(opts.title)} | ${esc(brand.siteName)}</title>
${brand.faviconUrl ? `<link rel="icon" href="${brand.faviconUrl}">` : ""}
<link rel="stylesheet" href="${opts.basePath}/help.css">
<link rel="stylesheet" href="${opts.basePath}/custom.css">
<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
</head><body>
<header>${brand.logoUrl ? `<a href="/"><img src="${brand.logoUrl}" alt="${esc(brand.siteName)}"></a>` : `<a href="/">${esc(brand.siteName)}</a>`}<a href="${opts.basePath}/">${esc(opts.title)}</a></header>
<main data-st-help${opts.contactUrl ? ` data-contact="${esc(opts.contactUrl)}"` : ""}>
<h1>${esc(opts.title)}</h1>
<form class="search" role="search" onsubmit="return false">
  <input type="search" name="q" placeholder="Search questions and terms" aria-label="Search help" autocomplete="off" data-st-q>
  <div class="results" data-st-results aria-live="polite"></div>
</form>
<nav class="topics">${[...topics.keys()].map((t) => `<a href="#topic-${slugify(t)}">${esc(t)}</a>`).join("")}<a href="#glossary">Glossary</a></nav>
${faqHtml}
<h2 id="glossary">Glossary</h2>
${termsHtml}
</main>
<footer>${esc(brand.siteName)} · ${faqs.length} answers, ${terms.length} terms</footer>
${opts.endpoint ? `<script src="/tooltips-help.js" data-endpoint="${esc(opts.endpoint)}" defer></script>` : `<!-- add: <script src="/tooltips-help.js" data-endpoint="https://<worker>" defer></script> -->`}
</body></html>`;
  writeFileSync(join(opts.outDir, "index.html"), html);
}

function slugify(s: string): string { return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, ""); }
function esc(s: string): string { return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!); }

/** Write a user-owned stylesheet once. Later builds never touch it. */
export function ensureCustomCss(outDir: string, note: string): void {
  const p = join(outDir, "custom.css");
  if (existsSync(p)) return;
  writeFileSync(p, `/* ${note}
   This file is yours. tooltips.help never overwrites it.
   The generated stylesheet sets these variables; override any of them here:
     --primary  --text  --bg
   Or restyle any selector you see in the generated file. */

:root {
  /* --primary: #2a5fd0; */
}
`);
}
