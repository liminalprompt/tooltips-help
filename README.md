# tooltips.help

Crawls a website, proposes a list of terms its visitors may not know plus a set of FAQs, lets the site owner review them one card at a time, and publishes the result as tooltips on the site, static glossary pages, and a help center with search. Runs as a single Cloudflare Worker in the site owner's own account. The site itself can be hosted anywhere.

Docs for developers are in [docs/](docs/). Start with [docs/architecture.md](docs/architecture.md). Crawl your site, generate FAQs and a glossary, review every word, then deploy to **your own Cloudflare account**. No hosted service, no telemetry, no vendor key other than Cloudflare's.

- **Rendering:** a 5 KB client over [Floating UI](https://floating-ui.com) with the WAI-ARIA tooltip pattern.
- **Content:** generated once at setup from a crawl of your pages, using Workers AI models with JSON-schema output. Every term, definition, and variant is reviewed in a local UI before it ships.
- **Personalization:** a decision model ([Clef-flash](https://developers.cloudflare.com/workers-ai/models/clef-flash/)) picks which of five pre-approved framings to show. It never writes copy. Cheaper tiers (rules, a tiny in-browser model) handle most traffic so the model is the exception.
- **Glossary pages:** optional static, branded `/glossary/*` pages with `DefinedTerm` structured data, styled from tokens extracted from your own site.
- **Help center:** a static `/help/` page with FAQs by topic, an A to Z glossary, and search that only returns reviewed answers. Retrieval runs on AI Search in your account; Clef-flash picks the best answer or says there isn't one. Unanswered searches show up in stats as new FAQ candidates.
- **Readable by assistants:** every publish also writes `llms.txt`, `llms-full.txt`, a JSON feed, and Markdown twins of every page, so the assistants customers already use can quote the business's own reviewed answers. See [docs/agents.md](docs/agents.md).
- **Review deck:** one card per word, keep or skip with arrow keys, a real sentence from the site on every card.

## How it works

```
crawl ──► digest ──► FAQs ──► terms + definitions ──► 5 variants/term ──► review UI ──► bundle
                                                                                          │
   browser ◄── /bundle ──────────────────────────── Worker (your account) ◄───────────────┘
   hover   ──► /decide { compact session state } ──► rules → local model → Clef-flash → variant
   dwell/click ──► /events ──► KV (yours) ──► later: train local model
```

## Install: one Worker in your own Cloudflare account

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/liminalprompt/tooltips-help/tree/main/packages/worker)

The button creates the Worker and provisions everything it binds to: KV, two Workflows, an Analytics Engine dataset, and an AI Search instance. No API token is pasted anywhere; the Worker reaches Workers AI, storage, search and analytics through bindings.

Then:

1. **Protect the admin.** It lives at `https://<your-worker>.workers.dev/admin`. In the Cloudflare dashboard go to Zero Trust > Access > Applications, add a self-hosted application for that hostname with path `/admin*` (and `/api*`), and allow your email. Access is free for up to 50 users. If you'd rather not set that up yet, run `wrangler secret put ADMIN_PASSWORD` to gate the admin with a password.
2. **Open the admin**, type your site address, click Crawl, then Generate. Both run as Workflows inside your account; the Setup tab shows progress. A 300-page site takes a few minutes.
3. **Review** the cards. Keep, skip, edit.
4. **Publish.** One click updates the tooltips, the glossary pages, the help center and the search index. The Setup tab shows the one script tag to add to your site.

### Works with any site

Your site does not need to be on Cloudflare. WordPress, Shopify, Squarespace, a static host, anything publicly reachable. The Worker crawls it over plain HTTP, the tooltips are one script tag, and the pages and search run from the Worker. The Cloudflare account is only where the Worker lives. The crawl is blocked only by a login wall or bot protection on your site; for those, use the CLI's local crawler.

### Put the help center on your own subdomain

By default the help center and glossary are at `https://<your-worker>.workers.dev/help/` and `/glossary/`. To serve them at `help.example.com` instead:

1. In Cloudflare, add the domain `example.com` to your account if it is not there already (DNS only; you can keep hosting wherever it is), or use a domain already on Cloudflare.
2. In `wrangler.toml`, uncomment the `routes` line and set the pattern to `help.example.com`, then redeploy. Cloudflare creates the DNS record and certificate for you. From the dashboard: Workers > your Worker > Settings > Domains and Routes > Add custom domain.
3. Visiting `help.example.com` lands on the help center. The glossary is at `help.example.com/glossary/`.

If the domain is on Cloudflare, you can go further and route `/help/*` and `/glossary/*` on the main domain to the Worker, so the pages live at `example.com/help/`.

### Developer path: the CLI

Everything above can also run from a terminal, which is handy in CI or for sites that need a local crawler. The CLI and the Worker share the same pipeline code.

```bash
npm i -g tooltips-help
export CLOUDFLARE_API_TOKEN=...        # Workers AI, Workers KV, Workers Scripts, AI Search: edit; AI Search: run; Account Analytics: read
tooltips-help init https://example.com
# fill in cloudflare.accountId in tooltips-help.config.json
tooltips-help crawl
tooltips-help generate                 # add --quality for the paid copywriting model
tooltips-help review                   # opens http://localhost:4848
tooltips-help build
tooltips-help deploy
```

Then add to your site:

```html
<script src="/tooltips-help.js" data-endpoint="https://tooltips-help.<you>.workers.dev" defer></script>
```

Optional hooks so the decision layer knows about your customers, without this script ever reading your cookies:

```html
<script>
  window.TooltipsHelp = { hooks: { knownCustomer: () => !!window.__user, cartState: () => window.__cart?.state } };
</script>
```

## Packages

| Package | What |
|---|---|
| `packages/core` | Shared types, config schema (zod), term ranking and glossary-size suggestion, prompts as editable Markdown |
| `packages/cli` | `init`, `crawl`, `generate`, `review`, `build`, `deploy`. Local or AI Search crawler. Workers AI REST client. Glossary page renderer |
| `packages/client` | Floating UI tooltip runtime: DOM scan, first-occurrence wrapping, per-page cap, session state, feedback beacons |
| `packages/worker` | The Worker: public runtime (`/bundle`, `/decide`, `/events`, `/search`), published pages, and the hosted admin (`/admin`, `/api/*`) with crawl and generate Workflows |
| `packages/ui` | Static review UI served by `tooltips-help review` |

## Models

All run on Workers AI under your token. Defaults keep a free-tier account working end to end.

| Step | Default | Notes |
|---|---|---|
| Digest | `@cf/zai-org/glm-5.3-flash` | 1M context, whole site in a few calls |
| FAQs, terms | `@cf/openai/gpt-oss-120b` | JSON schema output |
| Variants | `@cf/openai/gpt-oss-120b` | `--quality` swaps to `@cf/zai-org/glm-5.3` (Workers Paid) |
| Decide | `@cf/cloudflare/clef-flash` | ~40 ms median, picks only |

## Admin UI design tokens

The review UI's colors, spacing, radii, type weights and motion come from [Shopify Polaris tokens](https://polaris.shopify.com/tokens) (MIT), built for small-business merchants. `packages/ui/scripts/polaris.mjs` copies the light-theme `:root` block into `public/polaris.css` at build time; `app.css` aliases a short list of semantic names (`--keep`, `--skip`, `--warn`, `--accent`, topic hues) onto `--p-*` variables and contains no color literals. Polaris names Inter first in its font stack but this project does not ship the font, so the UI falls back to the system face unless Inter is installed.

## Customizing the glossary and help pages

`build` writes `glossary.css` and `help.css` from your site's brand tokens on every run, so don't edit those. It also creates a `custom.css` next to each one the first time, and never touches it again. Put your overrides there: the generated styles use three variables (`--primary`, `--text`, `--bg`) and plain selectors, so most changes are one line. To change the markup itself, copy the generated HTML and serve your own; the client script only needs a `[data-st-help]` element with a search input inside it.

## Personalization levels

Set per profile in config. Level 0 never calls a model.

| Level | Behavior |
|---|---|
| 0 | Default definition only |
| 1 | Rules pick the profile's preferred framing |
| 2 | In-browser logistic model (once trained from your own events) |
| 3 | Clef-flash decides, cached per session and term |

## Glossary size

The CLI suggests a size from the crawl: roughly one term per 2.5 pages, bounded by a floor (25) and ceiling (250), never more than the number of candidates seen on three or more pages. The review UI shows pages crawled, candidates, projected coverage, and lets you drag the target. A per-page cap (default 6, first occurrence only) matters more than the total.

## Privacy

- Session state is first-party, compact, stored in one `localStorage` key, and sent only to your Worker.
- The client never reads cookies. Customer or cart state comes only from hooks you provide.
- Events (dwell, click) go to your KV. Nothing is collected centrally.
- Variants are generated and reviewed by you; the decision model can only choose among them.

## Try the review UI without a crawl

```bash
pnpm install && pnpm build
cd examples/demo && node ../../packages/cli/dist/bin.js review
```

## Status

Builds and runs end to end on sample data. The hosted admin (Worker + Workflows) and the CLI share one pipeline. Not yet run against a live site or a real Cloudflare account. Known gaps: editing a definition marks variants stale but does not regenerate them yet; `estimateNeurons` uses placeholder rates; the AI Search item upload follows the docs but is unexercised.

## License

Apache-2.0
