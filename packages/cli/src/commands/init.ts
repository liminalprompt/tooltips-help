import { writeFileSync, existsSync } from "node:fs";
import pc from "picocolors";
import { CONFIG_FILE } from "../state.js";

export async function init(url: string) {
  if (existsSync(CONFIG_FILE)) {
    console.log(pc.yellow(`${CONFIG_FILE} already exists, leaving it alone.`));
  } else {
    const hostname = new URL(url).hostname;
    const config = {
      site: { url, name: hostname, maxPages: 500 },
      cloudflare: { accountId: "YOUR_ACCOUNT_ID", tokenEnv: "CLOUDFLARE_API_TOKEN" },
      generation: { faqTarget: 100, glossaryTarget: null, perPageCap: 6 },
      glossaryPages: { enabled: true, basePath: "/glossary" },
      help: { enabled: true, basePath: "/help", title: "Help center" },
      personalization: { enabled: false, abTest: false },
      profiles: [
        {
          id: "cold",
          label: "First visit from paid search",
          rules: { minVisits: 1, utmCampaignIncludes: ["*"] },
          personalizationLevel: 0,
          preferredFraming: "plain",
        },
        {
          id: "returning-cart",
          label: "Returning with abandoned cart",
          rules: { minVisits: 2, cartState: "abandoned" },
          personalizationLevel: 0,
          preferredFraming: "resume",
        },
        {
          id: "enterprise",
          label: "Enterprise evaluator",
          rules: { minVisits: 2, device: "desktop", knownCustomer: false },
          personalizationLevel: 0,
          preferredFraming: "trust",
        },
      ],
    };
    writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2));
    console.log(pc.green(`Wrote ${CONFIG_FILE}`));
  }

  if (!existsSync("wrangler.toml")) {
    writeFileSync(
      "wrangler.toml",
      `name = "tooltips-help"
main = "dist/worker.js"
compatibility_date = "2026-10-01"

[ai]
binding = "AI"

[[kv_namespaces]]
binding = "CACHE"
id = "AUTO"   # tooltips-help deploy creates the namespace and fills this in

[[analytics_engine_datasets]]
binding = "EVENTS"
dataset = "tooltips_help_events"

# Lets the Worker answer /stats without an API token. Needs Wrangler 4.145+.
[analytics]
binding = "ANALYTICS_SQL"

# Help-center search: hybrid retrieval over your approved FAQs and terms.
# tooltips-help deploy creates this instance (built-in storage) and uploads the items.
[[ai_search]]
binding = "HELP_SEARCH"
instance_name = "tooltips-help-search"

[vars]
PER_PAGE_CAP = "6"
EVENTS_DATASET = "tooltips_help_events"
`,
    );
    console.log(pc.green("Wrote wrangler.toml"));
  }

  console.log(`
Next:
  1. Fill in cloudflare.accountId in ${CONFIG_FILE}
  2. export CLOUDFLARE_API_TOKEN=...
     permissions: Workers AI, Workers KV, Workers Scripts, AI Search: edit · AI Search: run · Account Analytics: read
  3. tooltips-help crawl
  4. tooltips-help generate
  5. tooltips-help review
`);
}
