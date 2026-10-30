# tooltips.help

Flashcards for your business. Crawl your site, swipe through the words your customers might not know, and publish them as glossary tooltips, definition pages, and a searchable help center. Everything runs in **your own Cloudflare account**.

Project home: [tooltips.help](https://tooltips.help) · npm package: `tooltips-help`

Self-hosted, personalized glossary tooltips for any website. Crawl your site, generate FAQs and a glossary, review every word, then deploy to **your own Cloudflare account**. No hosted service, no telemetry, no vendor key other than Cloudflare's.

- **Rendering:** a 5 KB client over [Floating UI](https://floating-ui.com) with the WAI-ARIA tooltip pattern.
- **Content:** generated once at setup from a crawl of your pages, using Workers AI models with JSON-schema output. Every term, definition, and variant is reviewed in a local UI before it ships.
- **Personalization:** a decision model ([Clef-flash](https://developers.cloudflare.com/workers-ai/models/clef-flash/)) picks which of five pre-approved framings to show. It never writes copy. Cheaper tiers (rules, a tiny in-browser model) handle most traffic so the model is the exception.
- **Glossary pages:** optional static, branded `/glossary/*` pages with `DefinedTerm` structured data, styled from tokens extracted from your own site.
- **Help center:** a static `/help/` page with FAQs by topic, an A to Z glossary, and search that only returns reviewed answers. Retrieval runs on AI Search in your account; Clef-flash picks the best answer or says there isn't one. Unanswered searches show up in stats as new FAQ candidates.
- **Review deck:** one card per word, keep or skip with arrow keys, a real sentence from your site on every card. Most owners clear a deck in under ten minutes.

## How it works

```
crawl ──► digest ──► FAQs ──► terms + definitions ──► 5 variants/term ──► review UI ──► bundle
                                                                                          │
   browser ◄── /bundle ──────────────────────────── Worker (your account) ◄───────────────┘
   hover   ──► /decide { compact session state } ──► rules → local model → Clef-flash → variant
   dwell/click ──► /events ──► KV (yours) ──► later: train local model
```

## Quick start

```bash
npm i -g @tooltips-help/cli
export CLOUDFLARE_API_TOKEN=...        # Workers AI + KV + Workers Scripts edit
tooltips-help init https://your-site.com
# fill in cloudflare.accountId in tooltips-help.config.json
tooltips-help crawl
tooltips-help generate                # add --quality for the paid copywriting model
tooltips-help review                  # opens http://localhost:4848
tooltips-help build
npx wrangler kv namespace create TOOLTIPS_HELP_CACHE   # paste id into wrangler.toml once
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
| `packages/worker` | Cloudflare Worker: `/bundle`, `/decide`, `/events`. Tiered decisions with KV cache |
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

Builds and runs end to end on sample data. Not yet run against a live site or a real Cloudflare account. Known gaps: editing a definition marks variants stale but does not regenerate them yet; `estimateNeurons` uses placeholder rates; the AI Search item upload follows the docs but is unexercised.

## License

Apache-2.0
