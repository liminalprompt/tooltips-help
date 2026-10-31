# Limits and costs

Numbers below are from Cloudflare's documentation as of October 2026 and should be re-checked before being quoted to anyone.

## Where money can go

| Resource | Free plan | Used by |
|---|---|---|
| Workers requests | 100,000 a day | every runtime and admin request |
| Workers AI | 10,000 neurons a day | generate (one-time), Clef-flash decisions and search picks |
| KV | 100,000 reads, 1,000 writes a day, 1 GB | state, bundle, pages, decision cache |
| Analytics Engine | 100,000 data points, 10,000 queries a day, 3 months retention | events, stats |
| Workflows | 100,000 executions a day | crawl, generate |
| AI Search | free tier exists; see its limits page | search retrieval, item storage |

## Setup cost

A generate run on a 200-page site makes roughly: 5 digest calls on the large-context model, 1 FAQ call, 1 terms call, one call per term for framings (so 50 to 100), and 1 brand call. Input is dominated by the digest step, about 1.3 tokens per word of page text. The CLI prints an estimate before running, using the published per-model rates (neurons per million tokens, input and output): `glm-4.7-flash` 5,500 and 36,400; `gpt-oss-120b` 31,818 and 68,182; `glm-5.3-flash` 13,636 and 45,455; `glm-5.3` 127,273 and 400,000; `clef-flash` 3,455 input only. A 200-page site is about 350,000 digest tokens: roughly 2,700 neurons for the digest on `glm-4.7-flash` (a reasoning model, so its output tokens include thinking), about 3,300 for framings and 1,000 for the FAQ, terms and brand calls on `gpt-oss-120b`, so about 7,000 in all. That is inside the 10,000-a-day free allowance; a 500-page site is not, and the run then needs a second day or Workers Paid.

Which models the free plan can run matters as much as the rates. Cloudflare's pricing page lists models that need a paid billing method regardless of neuron count; as of October 2026 that list includes `glm-5.3-flash`, `glm-5.3`, `glm-5.2`, the `deepseek-v4` family and `kimi-k2.x`. None of the defaults are on it. The `--quality` framing model (`glm-5.3`) is, and costs about $1.40 per million input tokens.

## Runtime cost

With personalization off: tooltips make no model calls. Help search still makes a Clef-flash call when retrieval alone cannot settle a query. Other costs are Workers requests, KV reads, and Analytics writes, all within free limits for a site with a few thousand visitors a day.

With Clef-flash on: one call per term per session shape, cached 30 minutes. Clef-flash is $0.038 per million input tokens and a decision request is a few hundred tokens. Search picks are similar and cached per query for an hour.

## Limits that shape the code

- **KV writes, 1,000 a day free.** This is why events go to Analytics Engine and why the review UI writes one key per action rather than per keystroke.
- **Worker subrequests, 50 per invocation free.** This is why the crawl runs as a Workflow in batches of ten.
- **Clef state truncation, about 2K tokens of text state on the hosted model.** This is why `/decide` and `/search` send small structured state.
- **AI Search web crawler only indexes domains on the same account.** This is why the Worker does its own crawl and uses AI Search only as item storage plus retrieval.
- **Analytics Engine retention, 3 months.** Long-term trends need a rollup; none exists yet.
