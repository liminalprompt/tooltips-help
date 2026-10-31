#!/usr/bin/env node
import { Command } from "commander";
import { init } from "./commands/init.js";
import { crawl } from "./commands/crawl.js";
import { generate } from "./commands/generate.js";
import { review } from "./commands/review.js";
import { build } from "./commands/build.js";
import { deploy } from "./commands/deploy.js";
import { statsCmd } from "./commands/stats.js";

const program = new Command()
  .name("tooltips-help")
  .description("Self-hosted personalized glossary tooltips on your own Cloudflare account")
  .version("0.1.0");

program.command("init").description("Create a config file and wrangler.toml").argument("<url>").action(init);
program.command("crawl").description("Crawl the site and extract page text").action(crawl);
program.command("generate").description("Generate FAQs, terms, variants, and brand tokens").option("--quality", "Use the paid copywriting model").option("--stale", "Only rewrite framings for terms whose definition was edited in review").action(generate);
program.command("review").description("Open the local review UI").option("-p, --port <port>", "Port", "4848").action(review);
program.command("build").description("Write the bundle, client script, and optional glossary pages").action(build);
program.command("stats").description("Show tooltip analytics from your Analytics Engine dataset").option("-d, --days <days>", "Window in days", "30").action(statsCmd);
program.command("deploy").description("Deploy the Worker and upload the bundle to KV").action(deploy);

program.parse();
