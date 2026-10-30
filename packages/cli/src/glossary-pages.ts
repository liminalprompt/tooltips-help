import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { Bundle, SiteBrand, Term } from "@tooltips-help/core";

/**
 * Static, framework-free glossary pages styled from the site's extracted brand tokens.
 * One page per term plus an index. Includes DefinedTerm structured data.
 */
export function renderGlossaryPages(bundle: Bundle, brand: SiteBrand, basePath: string, outDir: string): number {
  mkdirSync(outDir, { recursive: true });
  const css = `
:root{--primary:${brand.colors.primary};--text:${brand.colors.text};--bg:${brand.colors.background}}
body{margin:0;font-family:${brand.fontFamily},system-ui,sans-serif;color:var(--text);background:var(--bg);line-height:1.6}
main{max-width:720px;margin:0 auto;padding:48px 20px}
header{display:flex;align-items:center;gap:12px;padding:16px 20px;border-bottom:1px solid rgba(0,0,0,.08)}
header img{height:28px}
a{color:var(--primary)}
h1{font-size:2rem;margin:0 0 .5rem}
.def{font-size:1.15rem}
.faq{margin-top:2rem}
.faq h3{margin-bottom:.25rem}
ul.index{list-style:none;padding:0;columns:2;gap:24px}
ul.index li{margin:0 0 8px}
footer{padding:24px 20px;font-size:.85rem;opacity:.7;text-align:center}
`;
  writeFileSync(join(outDir, "glossary.css"), css);
  ensureCustomCss(outDir, "Glossary page styles.");

  const shell = (title: string, body: string, jsonLd?: object) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} | ${esc(brand.siteName)} glossary</title>
${brand.faviconUrl ? `<link rel="icon" href="${brand.faviconUrl}">` : ""}
<link rel="stylesheet" href="${basePath}/glossary.css">
<link rel="stylesheet" href="${basePath}/custom.css">
${jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>` : ""}
</head><body>
<header>${brand.logoUrl ? `<a href="/"><img src="${brand.logoUrl}" alt="${esc(brand.siteName)}"></a>` : `<a href="/">${esc(brand.siteName)}</a>`}<a href="${basePath}/">Glossary</a></header>
<main>${body}</main>
<footer>${esc(brand.siteName)} glossary</footer>
</body></html>`;

  for (const t of bundle.terms) {
    const faqs = bundle.faqs.filter((f) => t.relatedFaqIds.includes(f.id));
    const body = `<h1>${esc(t.term)}</h1>
<p class="def">${esc(t.definition)}</p>
${t.aliases.length ? `<p><small>Also: ${t.aliases.map(esc).join(", ")}</small></p>` : ""}
${faqs.length ? `<section class="faq"><h2>Related questions</h2>${faqs.map((f) => `<h3>${esc(f.question)}</h3><p>${esc(f.answer)}</p>`).join("")}</section>` : ""}`;
    const jsonLd = {
      "@context": "https://schema.org",
      "@type": "DefinedTerm",
      name: t.term,
      description: t.definition,
      inDefinedTermSet: `${basePath}/`,
    };
    writeFileSync(join(outDir, `${slug(t)}.html`), shell(t.term, body, jsonLd));
  }

  const index = `<h1>Glossary</h1><p>${bundle.terms.length} terms used across ${esc(brand.siteName)}.</p>
<ul class="index">${[...bundle.terms].sort((a, b) => a.term.localeCompare(b.term)).map((t) => `<li><a href="${basePath}/${slug(t)}.html">${esc(t.term)}</a></li>`).join("")}</ul>`;
  writeFileSync(join(outDir, "index.html"), shell("Glossary", index));
  return bundle.terms.length + 1;
}

export function slug(t: Term): string {
  return t.term.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}
function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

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
