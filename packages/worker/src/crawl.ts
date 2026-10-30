import type { CrawledPage } from "@tooltips-help/core";

/**
 * Fetch one page and extract readable text with HTMLRewriter (streaming, no DOM).
 * Returns the page plus same-origin links found on it.
 */
export async function fetchPage(url: string): Promise<{ page: CrawledPage | null; links: string[] }> {
  const origin = new URL(url).origin;
  let res: Response;
  try {
    res = await fetch(url, { headers: { "User-Agent": "tooltips.help crawler (+https://tooltips.help)", Accept: "text/html" }, redirect: "follow" });
  } catch { return { page: null, links: [] }; }
  if (!res.ok || !(res.headers.get("content-type") ?? "").includes("text/html")) return { page: null, links: [] };

  const chunks: string[] = [];
  let title = "";
  let skipDepth = 0;
  const links = new Set<string>();
  const rewriter = new HTMLRewriter()
    .on("title", { text(t) { title += t.text; } })
    .on("script,style,noscript,nav,footer,header,aside,[role=navigation],svg,iframe", {
      element(e) { skipDepth++; e.onEndTag(() => { skipDepth--; }); },
    })
    .on("a[href]", {
      element(e) {
        const href = e.getAttribute("href");
        if (!href) return;
        try {
          const u = new URL(href, url);
          u.hash = "";
          if (u.origin === origin && !/\.(pdf|jpg|jpeg|png|gif|svg|webp|zip|mp4|mp3|css|js|xml)$/i.test(u.pathname)) links.add(u.toString());
        } catch {}
      },
    })
    .on("body *", { text(t) { if (skipDepth === 0 && t.text.trim()) chunks.push(t.text); } });
  await rewriter.transform(res).text();
  const text = chunks.join(" ").replace(/\s+/g, " ").trim();
  if (text.length < 200) return { page: null, links: [...links] };
  return { page: { url: res.url || url, title: title.trim(), text: text.slice(0, 60_000), wordCount: text.split(" ").length }, links: [...links] };
}

/** Seed URLs: sitemap.xml if present, else the start URL. */
export async function discover(startUrl: string, max: number): Promise<string[]> {
  const origin = new URL(startUrl).origin;
  const out: string[] = [];
  try {
    const r = await fetch(`${origin}/sitemap.xml`, { headers: { "User-Agent": "tooltips.help crawler" } });
    if (r.ok) {
      const xml = await r.text();
      for (const m of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
        const u = m[1];
        if (u.startsWith(origin) && !u.endsWith(".xml")) out.push(u);
        if (out.length >= max) break;
      }
    }
  } catch {}
  if (!out.includes(startUrl)) out.unshift(startUrl);
  return out.slice(0, max);
}
