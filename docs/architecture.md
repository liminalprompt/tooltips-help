# Architecture

## What it is

One Cloudflare Worker per site. The Worker has two faces:

- **Public runtime.** The site's pages load a small script from the Worker. The script asks the Worker which terms exist, wraps them on the page, and asks the Worker which wording to show when a visitor hovers. The Worker also serves the glossary pages and help center and answers help-center searches.
- **Admin.** A review UI at `/admin` and a JSON API at `/api/*`. The owner enters the site address, starts a crawl and a generation run (both are Cloudflare Workflows), reviews the output card by card, and publishes.

There is also a CLI that drives the same pipeline from a terminal. It exists for CI and for sites the Worker cannot crawl. The Worker and the CLI share the code in `packages/core`.

## Packages

```
packages/
  core/     types, config schema, ranking, the generation pipeline, page renderers, prompts
  worker/   the Worker: runtime routes, admin API, Workflows, publish, asset serving
  client/   the browser script (tooltips + help-center search), built with esbuild
  ui/       the admin UI: static HTML/CSS/JS, served by the Worker (and by the CLI's review server)
  cli/      the terminal driver: init, crawl, generate, review, build, deploy, stats
```

`core` has no runtime dependencies beyond `zod`. It never touches the filesystem except in one subpath export (`@tooltips-help/core/prompts`) used only by the CLI. The Worker imports the prompt Markdown files as text at bundle time.

## Data flow

```
owner enters site URL
   -> CrawlWorkflow: fetch pages over HTTP, extract text with HTMLRewriter   -> KV state:pages
   -> GenerateWorkflow:
        digest   per-page summary + candidate terms (Workers AI, JSON schema) -> KV state:digests
        faqs     questions and answers from the summaries                     -> KV state:faqs
        terms    rank candidates, pick N, write definitions                   -> KV state:terms, state:size-suggestion
        variants five framings per term                                       -> KV state:terms (updated)
        brand    font and colors from the homepage HTML                       -> KV state:brand
owner reviews in /admin (edits write back to KV state:*)
owner clicks Publish:
        bundle   approved terms + FAQs + config                               -> KV bundle
        pages    glossary and help center HTML/CSS                            -> KV page:<path>
        search   one Markdown item per term and FAQ                           -> AI Search instance
visitor loads site:
        script  GET /bundle              (terms, no variants)
        hover   POST /decide             (compact session state -> framing + text)
        events  POST /events             (dwell, clicks -> Analytics Engine)
        search  POST /search             (AI Search retrieval -> Clef picks or declines)
```

Every arrow stays inside the owner's Cloudflare account. The only outbound traffic is the Worker fetching the owner's own site, during setup and for the install and `llms.txt` checks, plus the team's public keys at Cloudflare when Access runs as a Zero Trust application.

## The three things that are deliberately separate

1. **Generation is one-time and reviewed.** Models write text only during the generate run. Everything a visitor can see was explicitly kept in the review UI: publish includes a word or question only when the owner reached it and kept it (`approved` and `reviewed`, `isKept` in core).
2. **Decisions at runtime only pick.** `/decide` and `/search` can choose among approved texts or decline. They never produce text.
3. **Personalization is optional.** With it off, every visitor gets the plain definition and no model is called at runtime. See [personalization.md](personalization.md).

## State

All admin state is JSON in the `CACHE` KV namespace under `state:<name>`, mirroring the files the CLI writes to `.tooltips-help/<name>.json`. That is why the same review UI works against the Worker and against the CLI's local server. See [worker.md](worker.md) for the full key list.
