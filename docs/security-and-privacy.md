# Security and privacy

## What runs where

Everything runs in the site owner's Cloudflare account: the Worker, KV, Workflows, Analytics Engine, AI Search, and all Workers AI calls. The project has no servers of its own and no telemetry. The Worker makes outbound requests only to the owner's site, during setup and for the install and `llms.txt` checks, plus the team's public keys at Cloudflare when Access runs as a Zero Trust application.

## What is collected from visitors

Per tooltip interaction: term id, event type, framing, decision source, page path, profile id, dwell milliseconds. Per search: the normalized query text. All of it goes to the owner's Analytics Engine dataset.

The client keeps one `localStorage` record: visit count, pages this session, last-seen time, first referrer hostname, first `utm_campaign`. It sends a derived session summary with `/decide`. It does not read cookies, set identifiers, or fingerprint. `knownCustomer` and `cartState` exist only if the site supplies them through hooks.

Search queries are the most sensitive thing stored. They are normalized (lowercased, whitespace collapsed) and cut at 200 characters, and they live in Analytics Engine for three months. `help.searchLog` (Install page, "Search logging") controls what is written: `queries` (default) keeps the text so unanswered questions surface as FAQ candidates, `counts` records only that a search hit or missed, `none` records nothing. The three-month retention is Analytics Engine's own and cannot be shortened per dataset, so a site that must not keep visitor text should choose `counts` or `none`.

## The admin surface

`/admin`, `/api` and `/stats` are the only routes that read state or write it. A fresh deploy serves a claim page until someone sets a password, so there is no unauthenticated window. The password is stored as a PBKDF2 hash in KV; sessions are HMAC-signed cookies, 30 days, HttpOnly and Secure. Cloudflare Access in front of the Worker is honored instead and is the better choice for teams: either enabled on the Worker from the dashboard (the runtime verifies it) or as a Zero Trust application whose JWT the Worker verifies with `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD`. The Access header alone is never trusted. Details in worker.md under Auth.

The claim model has one real weakness: whoever opens the admin first owns it. The deploy button gives the owner the URL at the moment the Worker exists, so in practice that is them. Two limits narrow the exposure: the claim page only works for 30 minutes after the Worker's first request, so a deployed-and-forgotten Worker cannot be claimed by a later scan of workers.dev names, and `workers.dev` names are not published anywhere by the project. For a team or anything sensitive, enable Cloudflare Access on the Worker before the first visit. Resetting means deleting the `admin:password` and `admin:secret` keys in KV from the Cloudflare dashboard; deleting `admin:boot` reopens the claim window.

`/api/config` accepts a full config object and validates it with the schema. It does not accept secrets; there are none in the config.

## Runtime routes

`/bundle`, `/decide`, `/events`, `/help-bundle`, `/search` are public by design, since the visitor's browser calls them. `ALLOWED_ORIGINS` limits which browser origins may call them. `/decide` validates the session body, bounds every field, and buckets the visit count in its cache key; a malformed body gets a 400, never a 500. `/events` caps bodies at 64 KB, accepts at most 200 events, and drops any whose term id is not in the published bundle or whose type is unknown. `/search` cuts queries at 200 characters and caches by normalized query.

Before a high-traffic deployment, enable the optional `RATE_LIMIT` binding in wrangler.toml: a per-IP limit on the three POST routes, which bounds how many Clef calls one visitor can cause.

## Content-Security-Policy on the site

If the site sends a strict CSP, the tooltip script needs two allowances: `script-src` for the Worker origin (the script tag loads from it) and `connect-src` for the same origin (`/bundle`, `/decide`, `/events`, and in the help center `/help-bundle` and `/search`). The script injects its styles, so `style-src` needs `'unsafe-inline'` or a nonce the site already uses. Details with an example in client.md under Install.

## Content safety

Models write text only during generate, and only the owner sees that text until they approve it. The runtime can select among approved texts or decline. There is no path by which model output reaches a visitor unreviewed.

The prompts instruct the model to use only what the site says and never to reference the visitor. That is a prompt, not a guarantee; review is the guarantee.

## Dependencies

Runtime: `@floating-ui/dom` in the client; `zod` in core. Admin UI: no dependencies; it loads three Google Fonts families with system fallbacks. CLI: `commander`, `crawlee`, `cheerio`, `picocolors`, plus `wrangler` through `npx`. All MIT or Apache 2.0.
