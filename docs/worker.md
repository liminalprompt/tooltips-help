# The Worker

Source: `packages/worker/src`. Entry: `index.ts`. Config: `wrangler.toml` at the repo root (so the Deploy to Cloudflare button and Workers Builds can build the whole workspace; the Worker imports `packages/core` and serves `packages/ui` and `packages/client`).

## Routes

Public runtime (CORS enabled, see `ALLOWED_ORIGINS`):

| Method | Path | Does |
|---|---|---|
| GET | `/bundle` | Client-safe subset of the published bundle: term ids, names, aliases, definitions, scores, glossary slugs. No framings. Cached 5 minutes. |
| POST | `/decide` | Body: session state (see [client.md](client.md)) plus `path`. Returns `{ framing, show, source, text }`. Logs a `show` data point. |
| POST | `/events` | Body: array of client events. Each becomes an Analytics Engine data point. Returns 204. |
| GET | `/help-bundle` | FAQs and terms for the help center's in-browser search. |
| POST | `/search` | Body: `{ q, candidates? }`. Retrieval via AI Search, then Clef picks or declines. Returns `{ best, confidence, source, results }`. Cached per normalized query for an hour. |
| GET | `/stats?days=30` | Aggregates via the Analytics SQL binding. Gated like the admin (401 otherwise). 501 if the binding is missing. |
| GET | `/tooltips-help.js` | The client script, from static assets. |
| GET | `/llms.txt`, `/llms-full.txt`, `/glossary.json` | Agent files from KV. See agents.md. |
| GET | `/glossary/*`, `/help/*` | Published pages and their Markdown twins from KV. A path without a trailing slash or extension redirects to the slash form. 404 before publish. |
| GET | `/` | Redirects to the help center (or glossary) once published; a short setup note before that. |

Every path is root-relative, so the Worker serves the same pages on its workers.dev address, on a custom domain like `help.example.com`, or on a folder of the site's own domain when `example.com/help/*` (and the glossary and agent-file paths) are routed to it. In the folder case the owner sets `pagesOrigin` so links in the agent files and the admin use the site's domain; the help center page still calls the Worker's own origin for `/help-bundle` and `/search`, so the runtime routes never need routing. Never route `/` or `/*` of the main domain: the root redirect would take over the homepage.

Admin (gated, see Auth):

| Method | Path | Does |
|---|---|---|
| GET | `/admin/`, `/admin/*` | Review UI from static assets. `/admin` redirects to `/admin/`. |
| GET, PUT | `/api/state/<key>` | Read or replace one state blob. Keys: `pages`, `digests`, `faqs`, `terms`, `size-suggestion`, `brand`, `bundle`. |
| GET, PUT | `/api/config` | The config object. PUT validates with the schema. |
| GET | `/api/stats?days=` | Same as `/stats`, for the UI. |
| GET | `/api/status` | Mode, site, counts, job records, the script snippet, help and glossary URLs. |
| POST | `/api/site` | Body `{ url, maxPages? }`. Creates the config with defaults on first call. |
| POST | `/api/crawl` | Starts `CrawlWorkflow`. 409 if one has run in the last 10 minutes and is still marked running. |
| POST | `/api/generate` | Body `{ quality?, scope? }`. Starts `GenerateWorkflow`. `scope: "stale"` rewrites only the framings of terms whose definition was edited (each framing keeps its approve or skip choice); 400 if none are stale. Otherwise the full run; 400 without a crawl. |
| POST | `/api/publish` | Builds the bundle, renders pages and agent files, syncs search items. Synchronous. |
| POST | `/api/check-llms` | Fetches `<site origin>/llms.txt` and reports whether it matches the published file. |
| POST | `/api/check-install` | Fetches the site homepage and reports whether the script tag is present. Result cached in KV `install:check`. |
| GET | `/api/wp-plugin` | A zip containing a one-file WordPress plugin that enqueues the script and redirects `/llms.txt`. |
| POST | `/api/auth/claim`, `/api/auth/login`, `/api/auth/logout` | See Auth. |

## Bindings

| Binding | Type | Used for |
|---|---|---|
| `AI` | Workers AI | Generation (Workflows) and Clef-flash at runtime |
| `CACHE` | KV | All state, the bundle, published pages, decision cache |
| `ASSETS` | Static assets | `assets/admin/*` and `assets/tooltips-help.js`, collected by `scripts/assets.mjs` at build |
| `CRAWL`, `GENERATE` | Workflows | The two background jobs |
| `EVENTS` | Analytics Engine | One data point per event |
| `ANALYTICS_SQL` | Analytics SQL | Reading aggregates without a token. Optional. |
| `HELP_SEARCH` | AI Search instance | Retrieval for `/search`; item upload on publish. Optional. |

Variables: `PER_PAGE_CAP`, `EVENTS_DATASET`, `ALLOWED_ORIGINS` (comma-separated; unset means any origin). Secret: `ADMIN_PASSWORD`.

The `assets` block sets `run_worker_first = true` and `html_handling = "none"` so the Worker gates `/admin` before the asset layer answers and so `/admin/index.html` is served as is.

## KV keys

| Key | Value |
|---|---|
| `config` | The config JSON |
| `state:<name>` | Admin state blobs, same shapes as the CLI's `.tooltips-help/<name>.json` |
| `bundle` | The published bundle read by `/bundle`, `/decide`, `/search` |
| `page:<path>` | Published page content, with `contentType` in metadata |
| `pages:index` | Array of published page paths, used to delete stale pages on republish |
| `job:crawl`, `job:generate`, `job:publish` | Progress records `{ status, message, done, total, startedAt, updatedAt, instanceId }` |
| `decide:<term>:<visits>:<device>:<cart>:<known>:<referrer>:<campaign>` | Cached Clef decision, 30 minutes |
| `local-model` | Optional trained logistic model (see personalization.md). Nothing writes this yet. |

Free-plan KV allows 1,000 writes a day. Publishing writes one key per page plus a handful more; swiping writes one key per action. Runtime routes write only the decision cache.

## Workflows

`CrawlWorkflow` (params `{ siteUrl, maxPages }`):

1. `discover`: read `/sitemap.xml` if present, else start from the URL.
2. `fetch batch N`: ten pages in parallel. Each page goes through `HTMLRewriter`: `script`, `style`, `noscript`, `nav`, `footer`, `header`, `aside`, `svg`, `iframe` and `[role=navigation]` are dropped; remaining text is joined; same-origin links are collected. Pages under 200 characters of text are skipped. Text is capped at 60,000 characters.
3. `save after batch N`: write pages to KV and update the job record.
4. Stops at `maxPages` pages, an empty queue, or 200 batches.

`GenerateWorkflow` (params `{ quality? }`): steps `digest`, `faqs`, `terms`, then `variants k/n` ten terms per step, then `brand`. Each step reads what it needs from KV and writes its result back, so a retried step is idempotent. Model calls use the `AI` binding with `response_format: { type: "json_schema" }` and the schemas in `packages/core/src/schemas.ts`.

Both wrap their body so a thrown error is written to the job record before the Workflow fails. The Install page polls `/api/status` every 3 seconds while a job is running.

## Publish

`publish.ts`:

1. Reads the terms and FAQs the owner kept (`approved` and `reviewed` both true, see `isKept` in core; generation sets `approved: true` as a default, so approved alone never publishes), builds a `Bundle` (approved framings only), writes it to `bundle` and `state:bundle`.
2. Renders glossary and help files with `renderGlossaryFiles` and `renderHelpFiles` from core. Writes each to `page:<path>`. Creates `page:<base>/custom.css` only if it does not exist. Deletes pages listed in the previous `pages:index` that are not in the new one.
3. If `help.enabled` and `HELP_SEARCH` is bound: lists existing items, uploads one Markdown item per kept FAQ (`faq-N.md`) and term (`term-N.md`), deletes items no longer wanted.

## Decision path

`decide()` in `index.ts`, in order:

1. `personalization.enabled` false: `plain`, source `default`.
2. `abTest` true: a framing chosen by a stable hash of the session fields, source `ab`.
3. No matching profile, or level 0: `plain`, `default`.
4. Level 1: the profile's `preferredFraming`, source `rules`.
5. Level 2: if `local-model` exists in KV and is confident, its prediction, source `local-model`; otherwise the level-1 result.
6. Level 3: cached Clef-flash decision if present; else one call with a `choice` question over approved framings and a `noul` question "would a tooltip help"; cached 30 minutes. On error, the level-1 result.

## Search path

`search.ts`:

1. Cache lookup by normalized query and bundle timestamp (Cache API).
2. If `HELP_SEARCH` is bound: hybrid search, up to 8 chunks, threshold 0.3, query rewriting off. Chunk `item.key` minus `.md` is the FAQ or term id. Without the binding, the client's lexical candidates are used.
3. If one result, or the top score is above 0.85 with a gap over 0.25: return it without a model call, source `lexical`.
4. Otherwise Clef-flash: `best` (choice over candidate ids) and `answered` (noul). If `answered` is under 0.35 the response has `best: null`.
5. Log `search` or `search_miss` with the query in `blob6`.

## Auth

`auth.ts`. Three ways in, checked in this order:

1. **Cloudflare Access.** Two forms, both verified. Access enabled on the Worker from its dashboard page (Settings > Domains & Routes > Enable Cloudflare Access) makes the runtime verify the identity before the Worker runs and expose it as `ctx.access`; that is accepted as is. Access set up as a self-hosted Zero Trust application for the hostname with paths `/admin*` and `/api*` sends a `Cf-Access-Jwt-Assertion` JWT; the Worker verifies it (RS256, the team's published keys, issuer, audience, expiry) when `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` are set. A bare header without those vars is ignored, since anyone can send a header.
2. **A password set on first visit.** Until one exists, every `/admin` and `/api` request gets a claim page. The first visitor sets a password (10+ characters), stored as a PBKDF2-SHA256 hash in KV `admin:password`. Later visits log in and receive a 30-day HMAC-signed cookie `th_admin`; the signing secret is generated once into KV `admin:secret`. `POST /api/auth/claim`, `/login`, `/logout`. The claim page is open for 30 minutes after the Worker's first request (KV `admin:boot` records that moment); after that it refuses, so a Worker that was deployed and never claimed cannot be taken over later by someone guessing its name. To reopen the window, delete `admin:boot` in KV.
3. **`ADMIN_PASSWORD` secret**, if set, is accepted as the password too, and via HTTP Basic auth.

A freshly deployed Worker is unusable until claimed, which is the point: there is no window where the admin is open. `/stats` is behind the same gate; the admin reads it through `/api/stats`.

Public runtime routes (`/bundle`, `/decide`, `/events`, `/help-bundle`, `/search`) are never gated. `ALLOWED_ORIGINS` restricts which pages may call them from a browser. `/decide` validates and bounds every field of the session (unknown shapes get a 400) and buckets the visit count in its cache key, so visitors cannot mint fresh paid calls by varying a string. `/events` caps bodies at 64 KB and drops events whose term id is not in the published bundle or whose type is unknown. An optional `RATE_LIMIT` binding (see wrangler.toml) adds a per-IP limit on the three POST routes.

## Local development

```bash
pnpm build                    # from the repo root: builds core and the client, collects the Worker's assets
npx wrangler dev --port 8787  # also from the root, where wrangler.toml lives
```

To deploy by hand, `pnpm run deploy` from the root builds everything, creates the AI Search instance if it is missing (`scripts/ensure-ai-search.mjs`; Wrangler binds to an instance but never creates one, and a deploy without it fails with error 10360), and runs `wrangler deploy`. AI Search also needs a one-time per-account service token, created at `https://dash.cloudflare.com/<account id>/ai/ai-search/tokens`. To keep a real KV id out of the committed file, copy `wrangler.toml` to `wrangler.local.toml` (gitignored), fill the id there, and deploy with `wrangler deploy -c wrangler.local.toml`. The KV namespace id in `wrangler.toml` is a placeholder that the Deploy button fills in; for a manual deploy, run `npx wrangler kv namespace create CACHE` once and paste the id.

`wrangler dev` runs KV, Workflows, and assets locally. The `AI` and `HELP_SEARCH` bindings are marked `remote = true` in `wrangler.toml` because they have no local emulation; calls go to your account and are billed. The crawl works fully offline from any public site. Markdown prompt imports need the `rules` entry in `wrangler.toml`; esbuild gets the same via `--loader:.md=text`.
