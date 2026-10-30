import type { CrawledPage } from "@tooltips-help/core";

/**
 * Local crawler using Crawlee. Follows same-origin links from the sitemap or homepage,
 * strips nav/footer/boilerplate, keeps body text.
 */
export async function crawlLocal(startUrl: string, maxPages: number): Promise<CrawledPage[]> {
  const { CheerioCrawler } = await import("crawlee");
  const pages: CrawledPage[] = [];
  const origin = new URL(startUrl).origin;

  const crawler = new CheerioCrawler({
    maxRequestsPerCrawl: maxPages,
    async requestHandler({ request, $, enqueueLinks }) {
      $("nav, footer, header, script, style, noscript, aside, [role=navigation]").remove();
      const text = $("main").text() || $("body").text();
      const clean = text.replace(/\s+/g, " ").trim();
      if (clean.length > 200) {
        pages.push({
          url: request.loadedUrl ?? request.url,
          title: $("title").first().text().trim(),
          text: clean,
          wordCount: clean.split(" ").length,
        });
      }
      await enqueueLinks({ strategy: "same-origin" });
    },
  });

  await crawler.run([startUrl]);
  return pages.filter((p) => p.url.startsWith(origin));
}
