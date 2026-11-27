# Plan: internal links from glossary definitions and FAQ answers

Status: not started. Written 2026-11-27 after the first full run on corporate3design.com.

## The idea

Glossary pages and FAQ answers should point back into the site. A visitor who reads what
"backlinks" means should see the two posts where the site actually talks about them; a visitor
who reads an FAQ answer should be one click from the page it was drawn from. That is good for
the visitor, good for search engines (real internal links from pages with structured data), and
good for assistants reading `llms-full.txt`, which can then cite the page rather than the summary.

No model writes a link. Every URL comes from the crawl, so nothing can be made up.

## What already exists

- `Term.pages`: `{ url, title, count }[]`, the pages a term appears on, sorted by count, built
  from the crawl in `buildCandidates`. Already shown in the review deck as "on N pages".
- `Faq.sourceUrls`: `string[]`, asked for in the FAQ schema and prompt. Model-chosen, so each one
  must be checked against the crawled URL set before it is trusted.
- `Term.example`: the real sentence from the site, with its page, used on review cards.
- The crawl's `pages` state has every URL with its title, available at publish time.
- The client already skips text inside `<a>` when it wraps terms (`scan.ts`, `SKIP` set), so
  server-side links on the help and glossary pages will not get a second tooltip on top.

## Phase 1: source links, about two hours

Rendering only. `packages/core/src/render.ts`, `publish.ts`, `build.ts`.

1. **Glossary term page**: under the definition, a short list "Where this comes up" with up to
   three pages from `t.pages`, highest count first, page title as link text. Skip the list when
   the only page is the glossary itself or there are no pages.
2. **FAQ answers** (help center `<details>` and the related-questions block on term pages):
   after the answer, "From: <page title>" for each `sourceUrl` that exists in the crawl, up to
   two. Resolve titles from the crawl's pages at publish time (pass a `url -> title` map into
   the renderers; the CLI has the same data in its state file).
3. **Guard**: drop any `sourceUrl` not in the crawled set, and log how many were dropped. If a
   site's run drops many, that is a prompt problem to look at, not something to paper over.
4. **Markdown twins and `llms-full.txt`**: the same links, as Markdown. Assistants then cite the
   real page.
5. **Styling**: one small-print line, `font-size:.85rem; opacity:.8`, so it reads as a footnote
   and not as more body text. Works with the existing `--primary` link color.

Done when: a glossary page and an FAQ on the live help center each link to a real page on
corporate3design.com, and the links appear in `llms-full.txt`.

## Phase 2: glossary cross-links, about an hour

Server-side, deterministic. In definitions and FAQ answers rendered on the help and glossary
pages, link the first mention of another glossary term to that term's page. Same
first-occurrence rule the client uses, but as `<a>`, so the pages interlink for search engines
and the links work without JavaScript. Never link a term to itself. Longest term first when two
overlap. Skip on the site's own pages: there the client's tooltip does this job.

Done when: the "Backlinks" page links "search engines" in its definition to the Search Engines
page, and the client adds no tooltip on top of that link.

## Phase 3, optional: show and edit sources in review

In the review deck's FAQ list, show the source pages under each answer with a remove control,
so the owner can drop a wrong attribution before publishing. Store removals in the FAQ's
`sourceUrls`. A config flag `links.sources` (default on) to turn Phase 1 off for owners who do
not want it.

## Not doing

- Model-authored inline links or anchor text. The model never sees or writes a URL.
- Links from tooltips on the site itself. The tooltip already links the term name to its
  glossary page; more links in a tooltip is noise.
- Click analytics on these links. `/events` only accepts term ids by design; leave it.

## Order of work when picking this up

1. Phase 1 steps 1 to 3, publish, check two pages live.
2. Step 4, check `llms-full.txt`.
3. Phase 2.
4. Commit each phase on its own.
