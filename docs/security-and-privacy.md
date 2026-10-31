# Security and privacy

## What runs where

Everything runs in the site owner's Cloudflare account: the Worker, KV, Workflows, Analytics Engine, AI Search, and all Workers AI calls. The project has no servers of its own and no telemetry. The Worker makes outbound requests only to the owner's site during a crawl.

## What is collected from visitors

Per tooltip interaction: term id, event type, framing, decision source, page path, profile id, dwell milliseconds. Per search: the normalized query text. All of it goes to the owner's Analytics Engine dataset.

The client keeps one `localStorage` record: visit count, pages this session, last-seen time, first referrer hostname, first `utm_campaign`. It sends a derived session summary with `/decide`. It does not read cookies, set identifiers, or fingerprint. `knownCustomer` and `cartState` exist only if the site supplies them through hooks.

Search queries are the most sensitive thing stored. They are normalized (lowercased, whitespace collapsed) and cut at 200 characters, and they live in Analytics Engine for three months. If a site expects visitors to type personal information into help search, it should turn off `search_miss` logging or shorten the retention; neither is configurable yet.

## The admin surface

`/admin` and `/api` are the only routes that read and write state. A fresh deploy serves a claim page until someone sets a password, so there is no unauthenticated window. The password is stored as a PBKDF2 hash in KV; sessions are HMAC-signed cookies, 30 days, HttpOnly and Secure. Cloudflare Access in front of the Worker is honored instead and is the better choice for teams. Details in worker.md under Auth.

The claim model has one real weakness: whoever opens the admin first owns it. The deploy button gives the owner the URL at the moment the Worker exists, so in practice that is them, but a shared or leaked URL before the first visit would let someone else claim it. Resetting means deleting the `admin:password` and `admin:secret` keys in KV from the Cloudflare dashboard.

`/api/config` accepts a full config object and validates it with the schema. It does not accept secrets; there are none in the config.

## Runtime routes

`/bundle`, `/decide`, `/events`, `/help-bundle`, `/search` are public by design. `ALLOWED_ORIGINS` limits which browser origins may call them. `/decide` and `/search` accept small JSON bodies and cache results; `/events` accepts up to 200 events per request and writes them without further validation beyond requiring a term and a type.

Things to add before a high-traffic deployment: a rate limit on `/search` (one Clef call per uncached query), a size cap on `/events` bodies, and an allowlist of term ids on `/events` so unknown ids are dropped.

## Content safety

Models write text only during generate, and only the owner sees that text until they approve it. The runtime can select among approved texts or decline. There is no path by which model output reaches a visitor unreviewed.

The prompts instruct the model to use only what the site says and never to reference the visitor. That is a prompt, not a guarantee; review is the guarantee.

## Dependencies

Runtime: `@floating-ui/dom` in the client; `zod` in core. Admin UI: no dependencies; it loads three Google Fonts families with system fallbacks. CLI: `commander`, `crawlee`, `cheerio`, `picocolors`, plus `wrangler` through `npx`. All MIT or Apache 2.0.
