import pc from "picocolors";
import type { CrawledPage } from "@tooltips-help/core";
import { loadConfig, writeState } from "../state.js";
import { crawlLocal } from "../crawl/local.js";

export async function crawl() {
  const cfg = loadConfig();
  console.log(pc.cyan(`Crawling ${cfg.site.url} (max ${cfg.site.maxPages} pages)`));
  const pages: CrawledPage[] = await crawlLocal(cfg.site.sitemap ?? cfg.site.url, cfg.site.maxPages);
  writeState("pages", pages);
  const words = pages.reduce((a, p) => a + p.wordCount, 0);
  console.log(pc.green(`${pages.length} pages, ${words.toLocaleString()} words -> .tooltips-help/pages.json`));
}
