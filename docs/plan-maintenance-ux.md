# Plan: life after the first publish

Status: not started. Notes from Dan on 2026-11-27 after the first real publish on
corporate3design.com, with what the admin can and cannot do today.

## The questions

- How do I add a word by hand?
- How do I get new FAQs? Can FAQs be generated from the words?
- Where do I edit a question?
- What does picking the admin up a month later look like for an owner or a team?

## What exists today

| Need | Today |
|---|---|
| Add a word the crawl missed | Nothing. Words only come from Generate. |
| Edit a word's definition or framings | Yes: the drawer on the Words page; edited words get "Needs rewrite" and a one-click "Rewrite N edited" that regenerates only their framings. |
| Edit a question or answer | No. Questions page only toggles include/exclude. |
| Add a question by hand | No. |
| New content on the site | "Crawl again" re-reads the site; digests for unchanged URLs are reused. Then Generate. |
| Generate again after reviewing | **Replaces** the term and FAQ lists. Keep/skip decisions and edits are lost. This is the biggest gap: today the owner must never press Generate twice. |
| Where the pages live | Defaults to the crawled site as of today; www is normalized to the host the site answers on. |

## Phase 1: Generate becomes a merge, not a replace (the one that matters)

`packages/worker/src/workflows.ts`, `packages/core/src/pipeline.ts`.

- Terms: match new candidates to existing terms by lower-cased name or alias. Existing terms
  keep their status, definition, framings and edits. New ones arrive as unreviewed and show up
  in the review deck. Terms that vanished from the site are flagged "not on the site any more",
  not deleted.
- FAQs: same by normalized question text. Existing stay; new arrive unapproved, in a
  "New questions" filter; the owner approves or dismisses.
- The Install page's Generate button says what it will do: "Find new words and questions.
  Your reviewed cards are kept."

Done when: Generate on an unchanged site produces zero changes; on a site with one new post it
produces a few new unreviewed cards and nothing else moves.

## Phase 2: add and edit by hand

- **Add a word**: a small form on the Words page (word, optional aliases, definition). The
  Worker writes it as an approved term with no framings and runs the framings step for it
  (the "stale" rewrite path already does per-term framings, reuse it). Pages it appears on
  come from a text search over the crawled pages in KV, no model.
- **Edit a question**: the Questions page gets the same drawer the Words page has: question,
  answer, topic, sources. Edited answers do not need a model.
- **Add a question**: same drawer, empty. Optionally "Draft an answer from the site" which runs
  the FAQ prompt against the digests for that one question; the owner still approves.
- **FAQs from words**: a "Suggest questions" action on a term that asks the FAQ prompt for 2 or 3
  questions about that term from its pages. Arrives unapproved.

## Phase 3: the month-later visit

- Overview shows: pages crawled and when, search misses since last publish (already in
  stats) as "questions visitors asked that you have no answer for", and words with low
  engagement. Each line is a button that lands on the right filter.
- "Crawl again" can be scheduled: a Cron Trigger in wrangler.toml (weekly), writes new
  unreviewed cards, never publishes. The owner gets a count on the Overview next visit.
- Team: Cloudflare Access with One-time PIN, documented as the team setup; the password claim
  stays for solo owners. Per-change attribution is out of scope.

## Small things noticed on the way

- Site name shows as `www.corporate3design.com` in page titles. Brand extraction should use
  the site's `<title>` or `og:site_name`, falling back to the hostname without www.
- 106 of the 108 FAQs are approved by default. Defaulting new FAQs to unapproved after the
  first publish (Phase 1) is the right behavior; on the first run approving all is fine.

## Order

Phase 1 first and alone; it changes what every later feature can assume. Then Phase 2's edit
drawer for questions, then add-a-word, then the rest as needed.
