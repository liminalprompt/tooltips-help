# Machine-readable publishing

Every publish also writes plain-text versions of the reviewed deck for AI assistants, answer engines, and crawlers. There is no model in this path. The files are static and derived only from approved content.

## Files

| Path | Content |
|---|---|
| `/llms.txt` | Index in the llmstxt.org convention: a one-paragraph summary, then links with one-line descriptions to the full file, the JSON feed, the help center, and up to 60 glossary terms. |
| `/llms-full.txt` | The whole deck inline: FAQs grouped by topic, then every term with its definition and aliases. One fetch gets everything. |
| `/glossary.json` | The same content as JSON: `{ site, url, generatedAt, source, terms[], faqs[] }`. |
| `<help>/index.md` | Markdown twin of the help center. FAQ headings carry `{#faq-N}` anchors. |
| `<glossary>/index.md` | Markdown list of terms with short definitions. |
| `<glossary>/<slug>.md` | One Markdown page per term that has a glossary page, with related FAQs. |

HTML pages advertise their twins with `<link rel="alternate" type="text/markdown">`. The HTML already carries `FAQPage` and `DefinedTerm` structured data.

All of these are served by the Worker from KV with `Access-Control-Allow-Origin: *` and a five-minute cache header. The CLI writes them under `dist/agents/`.

## Root placement

Assistants look for `llms.txt` at the root of the site's own domain. The Worker serves it at its own origin (and at a custom domain such as `help.example.com` if one is attached), which is not the site root for a site hosted elsewhere. Four ways to bridge that, shown on the Install page:

- Domain on Cloudflare, best: route `/llms.txt`, `/llms-full.txt` and `/glossary.json` on the main domain to the Worker (alongside `/help/*` and `/glossary/*`) and set `pagesOrigin` under "Where the pages live". The files are then served at the real root and every link inside them uses the site's domain.
- Domain on Cloudflare, no routes: a redirect rule from `/llms.txt` and `/llms-full.txt` to the Worker's URLs.
- WordPress on another host: an llms.txt plugin pointed at the Worker URL, or two `.htaccess` lines the Install page generates.
- Anything else: copy the two files to the root after each publish.

"Check my domain" on the Install page fetches `<site origin>/llms.txt`, follows redirects, and compares the first line with the published file.

## Content signals

`agents.signals` holds three values, each `yes`, `no`, or `unset`: `search`, `aiInput` (use in AI answers), `aiTrain`. The Install page turns them into a `robots.txt` snippet using the `Content-Signal` line convention, plus a comment pointing at `llms.txt`. Unset keys are omitted. Defaults: search yes, AI answers yes, training unset.

The project generates the lines and shows them. It does not write to the owner's `robots.txt`; that file belongs to the owner's site. Whether crawlers honor the signals is up to the crawlers.

## Config

```json
"agents": {
  "enabled": true,
  "summary": "Optional one paragraph about the business for the top of llms.txt",
  "signals": { "search": "yes", "aiInput": "yes", "aiTrain": "unset" }
}
```

When `summary` is empty a generic sentence naming the site is used. A generated summary from the crawl digest is a reasonable next step.

## Why this and not a chatbot

A chatbot on the site would generate sentences, which breaks the rule that nothing unreviewed reaches a visitor, costs money per question, and needs rate limiting on a public endpoint. Publishing the reviewed deck as text gives every assistant the visitor already uses the business's own words as a source, for free, with no model in the loop. Search misses in stats still show what questions the deck does not answer.
