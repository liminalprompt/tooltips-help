# tooltips.help

<img src="marketing/site/img/review-deck.gif" width="960" alt="The review deck: one card at a time, each showing a proposed term, its definition and a sentence from the site, with Keep and Skip buttons.">

<img src="marketing/site/img/tooltip-live.png" width="960" alt="A tooltip open over the phrase fulfillment window on a demo shipping page.">

Both images are from the demo, with sample data from `examples/demo` (see [marketing/site/README.md](marketing/site/README.md)).

Project site: https://tooltips.help

Crawls a website, proposes a list of terms its visitors may not know plus a set of FAQs, lets the site owner review them one card at a time, and publishes the result as tooltips on the site, static glossary pages, and a help center with search. Runs as a single Cloudflare Worker in the site owner's own account. The site itself can be hosted anywhere.

Landing page: [marketing/site/index.html](marketing/site/index.html). Docs for developers are in [docs/](docs/). Start with [docs/architecture.md](docs/architecture.md). Crawl your site, generate FAQs and a glossary, review every word, then deploy to **your own Cloudflare account**. No hosted service, no telemetry, no vendor key other than Cloudflare's.

- **Rendering:** a client of about 25 KB minified, built on [Floating UI](https://floating-ui.com) with the WAI-ARIA tooltip pattern.
- **Content:** generated once at setup from a crawl of your pages, using Workers AI models with JSON-schema output. Every term, definition, and variant is reviewed in the admin or the CLI's local UI before it ships.
- **Personalization:** a decision model ([Clef-flash](https://developers.cloudflare.com/workers-ai/models/clef-flash/)) picks which of five pre-approved framings to show. It never writes copy. Off by default. Profile rules can settle a decision without a model, and a tiny in-browser model has a slot but no trainer yet.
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
   dwell/click ──► /events ──► Analytics Engine (yours) ──► later: train local model
```

## Install: one Worker in your own Cloudflare account

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/liminalprompt/tooltips-help)

The button creates the Worker and provisions everything it binds to: KV, two Workflows, an Analytics Engine dataset, and an AI Search instance. No API token is pasted anywhere; the Worker reaches Workers AI, storage, search and analytics through bindings.

One thing Cloudflare asks for once per account, before the first deploy: AI Search needs its own service token, created with one click at `https://dash.cloudflare.com/<account id>/ai/ai-search/tokens`. Without it, creating the search instance fails with "No AI Search API token found". The deploy script creates the instance itself once the token exists.

Then:

1. **Open the admin** at `https://<your-worker>.workers.dev/admin`. The first visit asks you to set a password; after that it is required. The claim page works for 30 minutes after the Worker's first request; delete the `admin:boot` key in KV to reopen it, or set an `ADMIN_PASSWORD` secret. (Cloudflare Access is the better choice for teams, and no password is asked: enable it on the Worker from the dashboard, or run it as a Zero Trust application with `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` set so the Worker can verify the token. See [docs/worker.md](docs/worker.md) under Auth.)
2. **Type your site address**, click Crawl, then Generate. Both run as Workflows inside your account; the admin's Install page shows progress. A 300-page site takes a few minutes.
3. **Review** the cards. Keep, skip, edit.
4. **Publish.** One click updates the tooltips, the glossary pages, the help center, the search index, and the files assistants read. The Install page then shows the one script tag to add to your site, a "Check my site" button that confirms it is there, and a WordPress plugin download that adds the tag for you.

### Works with any site

Your site does not need to be on Cloudflare. WordPress, Shopify, Squarespace, a static host, anything publicly reachable. The Worker crawls it over plain HTTP, the tooltips are one script tag, and the pages and search run from the Worker. The Cloudflare account is only where the Worker lives. The crawl is blocked only by a login wall or bot protection on your site; for those, use the CLI's local crawler.

### Put the help center on your own domain

By default the help center and glossary are at `https://<your-worker>.workers.dev/help/` and `/glossary/`. Two ways to move them onto your domain. Both are commented examples in `wrangler.toml`.

**A subdomain, `help.example.com`.** Works with any registrar and any host for the site itself.

1. In Cloudflare, add the domain `example.com` to your account if it is not there already (DNS only; you can keep hosting wherever it is), or use a domain already on Cloudflare.
2. In `wrangler.toml`, uncomment the custom-domain `routes` line and set the pattern to `help.example.com`, then redeploy. Cloudflare creates the DNS record and certificate for you. From the dashboard: Workers > your Worker > Settings > Domains and Routes > Add custom domain.
3. Visiting `help.example.com` lands on the help center. The glossary is at `help.example.com/glossary/`.

**A folder on the main domain, `example.com/help/`.** Needs the domain proxied through Cloudflare (orange cloud). The Worker takes only the paths you route to it; the rest of the site is untouched.

1. In `wrangler.toml`, uncomment the folder `routes` block: `/help/*`, `/glossary/*`, and the three agent files `/llms.txt`, `/llms-full.txt`, `/glossary.json`. Redeploy. The same routes can be added from the dashboard under Domains and Routes.
2. On the admin's Install page, under "Where the pages live", enter `https://example.com` and publish again. Links inside `llms.txt` and `glossary.json`, and the help and glossary links in the admin, now point at your domain. The tooltips and search keep calling the Worker's own address, so nothing else changes.

With the folder option, `llms.txt` sits at the root of your real domain, which is where assistants look for it, so no redirect rule or plugin is needed for that.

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
<script src="https://tooltips-help.<you>.workers.dev/tooltips-help.js" data-endpoint="https://tooltips-help.<you>.workers.dev" defer></script>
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

All run on Workers AI under your token. Every default is available on the Workers Free plan; only the optional `--quality` model needs Workers Paid. A 200-page site's generate run is roughly 7,000 neurons against the 10,000-a-day free allowance; larger sites need a second day or Workers Paid. See [limits-and-costs.md](docs/limits-and-costs.md).

| Step | Default | Notes |
|---|---|---|
| Digest | `@cf/zai-org/glm-4.7-flash` | 131K context, 25 pages per call (thinking counts against its output cap), the cheapest JSON-capable model. `glm-5.3-flash` (1M context) is a drop-in if you have Workers Paid |
| FAQs, terms | `@cf/openai/gpt-oss-120b` | JSON schema output |
| Variants | `@cf/openai/gpt-oss-120b` | `--quality` swaps to `@cf/zai-org/glm-5.3` (Workers Paid) |
| Decide | `@cf/cloudflare/clef-flash` | ~40 ms median, picks only |

The prompts behind these steps are plain Markdown, so you can read exactly what the models are told and edit them: [digest](packages/core/src/prompts/digest.md), [FAQs](packages/core/src/prompts/faqs.md), [terms](packages/core/src/prompts/terms.md), [variants](packages/core/src/prompts/variants.md) and [brand](packages/core/src/prompts/brand.md).

### Optional: bring your own writer model

The default setup runs entirely on Workers AI and needs no external keys.

If you would rather have a different model write the FAQs, the term definitions and the five framings, set these three values, as Worker secrets or as environment variables for the CLI:

- `WRITER_API_KEY`
- `WRITER_API_URL`
- `WRITER_MODEL`

Those steps then go to any OpenAI-compatible Chat Completions endpoint that supports JSON-schema output, for example `https://api.slashy.com/v1` with model `prose`. If you set the key without the other two, generation stops with an error that says what is missing.

Digest, brand extraction, search and every visitor-facing runtime route stay on Cloudflare.

Privacy: when this is enabled, page summaries and term candidates are sent to that endpoint during generation, and only during generation. Visitors never reach it. Leave `WRITER_API_KEY` unset and nothing leaves Cloudflare.

## Admin UI design

The admin is set like a dictionary page: Newsreader for words and headings, IBM Plex Sans for the interface, IBM Plex Mono for paths and numbers, loaded from Google Fonts with system fallbacks. Ink on white, hairline rules instead of boxes, and one highlighter yellow that marks the same thing it marks on your site: the word that gets help. Every color is a variable at the top of `packages/ui/public/app.css`; there is no build step and no dependency.

## Customizing the glossary and help pages

`build` writes `glossary.css` and `help.css` from your site's brand tokens on every run, so don't edit those. It also creates a `custom.css` next to each one the first time, and never touches it again. Put your overrides there: the generated styles use three variables (`--primary`, `--text`, `--bg`) and plain selectors, so most changes are one line. To change the markup itself, copy the generated HTML and serve your own; the client script only needs a `[data-st-help]` element with a search input inside it.

## Personalization levels

Set per profile in config. Level 0 never calls a model.

| Level | Behavior |
|---|---|
| 0 | Default definition only |
| 1 | Rules pick the profile's preferred framing |
| 2 | In-browser logistic model. No trainer exists yet, so this behaves like level 1 |
| 3 | Clef-flash decides, cached per session and term |

## Glossary size

The CLI suggests a size from the crawl: roughly one term per 2.5 pages, bounded by a floor (25) and ceiling (250), never more than the number of candidates seen on three or more pages. The review UI shows pages crawled, candidates, projected coverage, and lets you drag the target. A per-page cap (default 6, first occurrence only) matters more than the total.

## Privacy

- Session state is first-party, compact, stored in one `localStorage` key, and sent only to your Worker.
- The client never reads cookies. Customer or cart state comes only from hooks you provide.
- Events (dwell, click) go to your Analytics Engine dataset. Nothing is collected centrally.
- Variants are generated and reviewed by you; the decision model can only choose among them.

## Try the review UI without a crawl

```bash
pnpm install && pnpm build
cd examples/demo && node ../../packages/cli/dist/bin.js review
```

## Status

The crawl and the glossary have been run against a live site and work. The tooltips are built but not yet fully tested on a live site. It builds and runs end to end on sample data, and the hosted admin (Worker + Workflows) and the CLI share one pipeline. Only terms and FAQs the owner explicitly kept in review are published. Known gaps: the AI Search item upload follows the docs but is unexercised against a live instance; Analytics Engine retention (three months) is Cloudflare's and cannot be shortened, so sites that must not keep search text should set `help.searchLog` to `counts` or `none`.

## License

Apache-2.0
