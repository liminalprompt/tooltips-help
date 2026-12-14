# The CLI

Source: `packages/cli/src`. Binary: `tooltips-help`. It runs the same pipeline as the hosted admin from a terminal, writing intermediate files to `.tooltips-help/` in the working directory.

Use it when:

- the site is behind a login or bot protection that blocks the Worker's crawl (the local crawler runs from your machine),
- you want the pipeline in CI,
- you want the generated files on disk to host yourself.

Otherwise the hosted admin is simpler.

## Requirements

Node 18 or newer. An API token in the environment variable named by `cloudflare.tokenEnv` (default `CLOUDFLARE_API_TOKEN`) with: Workers AI, Workers KV, Workers Scripts, AI Search: Edit; AI Search: Run; Account Analytics: Read. `wrangler` is run through `npx`; `wrangler login` also works instead of the token for deploy.

## Commands

| Command | Reads | Writes |
|---|---|---|
| `init <url>` | | `tooltips-help.config.json`, `wrangler.toml` |
| `crawl` | config | `.tooltips-help/pages.json` |
| `generate [--quality]` | config, pages | `digests.json`, `faqs.json`, `size-suggestion.json`, `terms.json`, `brand.json` |
| `review [-p port]` | all state | serves the UI at `http://localhost:4848`, edits write back to the same files |
| `build` | config, approved terms and FAQs, brand | `dist/bundle.json`, `dist/tooltips-help.js`, `dist/worker.js`, `dist/glossary/*`, `dist/help/*` |
| `deploy` | `dist/*` | creates the KV namespace on first run and writes its id into `wrangler.toml`; creates the AI Search instance; uploads items; puts the bundle in KV; `wrangler deploy` |
| `stats [-d days]` | | prints aggregates from Analytics Engine |

`generate` prints a neuron estimate before running, from the per-model rates on Cloudflare's Workers AI pricing page as of October 2026 (`NEURON_RATES` in `providers/workers-ai.ts`); a model missing from that table is estimated at a median rate, erring high. `generate --stale` rewrites only the framings of terms whose definition was edited in review, keeps each framing's approve or skip choice, and touches nothing else.

## Files on disk

```
tooltips-help.config.json   the config (see configuration.md)
wrangler.toml               written by init; deploy fills in the KV id
.tooltips-help/
  pages.json                [{ url, title, text, wordCount }]
  digests.json              [{ url, summary, terms }]
  faqs.json                 [{ id, question, answer, topic, sourceUrls, approved, reviewed }]
  size-suggestion.json      { pages, candidates, candidatesOnThreePlusPages, suggested, projectedCoverage, reasoning }
  terms.json                [Term]  (see core/src/types.ts)
  brand.json                { siteName, fontFamily, colors, logoUrl, faviconUrl }
  bundle.json               written by build
dist/
  bundle.json               the published bundle
  tooltips-help.js          the client script
  worker.js                 the Worker bundle, referenced by wrangler.toml
  glossary/                 index.html, <slug>.html, glossary.css, custom.css
  help/                     index.html, help.css, custom.css
```

`custom.css` files are created once and never overwritten by later builds.

## The review server

`review` is a plain Node HTTP server. It serves `packages/ui/public` and these endpoints:

- `GET/PUT /api/state/<key>` for the keys above,
- `GET/PUT /api/config`,
- `GET /api/stats` which calls the Analytics Engine SQL REST API with the token.

It does not implement `/api/status`, which is how the UI knows it is talking to the CLI and hides the setup steps on the Install page.

## Differences from the hosted admin

- The crawler is Crawlee's `CheerioCrawler` following same-origin links; the Worker uses `fetch` plus `HTMLRewriter`.
- Model calls go through the REST API with the token; the Worker uses the `AI` binding.
- Publishing is `build` then `deploy`; the Worker does both in one request.
- Pages are files you host; the Worker serves them from KV.
