# Configuration

The config is one JSON object validated by `ConfigSchema` in `packages/core/src/config.ts`. The CLI reads it from `tooltips-help.config.json` in the working directory. The hosted admin keeps it in KV under `config` and creates it with defaults when the owner saves a site address.

Defaults below are what the schema applies when a key is missing.

## `site`

| Key | Default | Meaning |
|---|---|---|
| `url` | required | Start URL for the crawl. Must be `http` or `https`. |
| `name` | hostname of `url` | Shown in page titles and prompts. |
| `sitemap` | none | Sitemap URL for the CLI crawler. The Worker crawler always tries `/sitemap.xml` first. |
| `maxPages` | 500 (CLI), 300 (hosted) | Hard cap on pages crawled. |

## `cloudflare`

Used by the CLI only. The hosted Worker reaches everything through bindings and ignores these.

| Key | Default | Meaning |
|---|---|---|
| `accountId` | required | Account for REST calls to Workers AI, AI Search, and Analytics Engine. |
| `tokenEnv` | `CLOUDFLARE_API_TOKEN` | Name of the environment variable holding the API token. The token is never written to disk. |
| `workerName` | `tooltips-help` | Worker name used in messages. |
| `kvNamespace` | `TOOLTIPS_HELP_CACHE` | Namespace title created on first deploy. |
| `aiSearchInstance` | `tooltips-help-search` | AI Search instance name for help-center search. |

## `models`

All model ids are Workers AI ids.

| Key | Default | Used for |
|---|---|---|
| `digest` | `@cf/zai-org/glm-4.7-flash` | Per-page summaries and candidate terms. 131K context; 25 pages per call, since its thinking counts against the output cap; free-plan eligible. `@cf/zai-org/glm-5.3-flash` (1M context) needs Workers Paid. |
| `extract` | `@cf/openai/gpt-oss-120b` | FAQs, term definitions, brand extraction. |
| `copywrite` | `@cf/openai/gpt-oss-120b` | The five framings per term. |
| `copywriteQuality` | `@cf/zai-org/glm-5.3` | Used for framings when `generation.useQualityTier` is true or `--quality` is passed. Needs Workers Paid. |
| `decide` | `@cf/cloudflare/clef-flash` | Runtime decisions. Currently fixed in code; this key is reserved. |

## `generation`

| Key | Default | Meaning |
|---|---|---|
| `faqTarget` | 100 | Maximum FAQs to write. |
| `glossaryTarget` | `null` | Number of terms to define. `null` means use the crawl's suggestion. |
| `glossaryFloor` | 25 | Lower bound for the suggestion. |
| `glossaryCeiling` | 250 | Upper bound for the suggestion. |
| `perPageCap` | 6 | Maximum distinct terms wrapped on one page. |
| `mentions` | `first` | Site default: wrap only the first mention of a term on a page, or `all` of them. Each term can override with its own `mentions`. |
| `placement.excludePaths` | cart, checkout, account, login, admin paths | Site-wide: no tooltip on a matching path, whatever the word. Exact paths or globs like `/checkout*`. Edited under Install in the admin. |
| `placement.skipSensitivePages` | `true` | The client stays silent on any page with a password field or a card-number field, whatever the path. |
| `variantMaxChars` | 160 | Hard cut applied to every framing text. |
| `useQualityTier` | false | Use `models.copywriteQuality` for framings. |

How the suggestion is computed is in `suggestGlossarySize` in `packages/core/src/ranking.ts`: about one term per 2.5 pages, clamped to the floor and ceiling, never more than the number of candidates that appear on three or more pages.

## `glossaryPages`

| Key | Default | Meaning |
|---|---|---|
| `enabled` | false in the schema; both `init` and the hosted admin set it true | Render one page per term that has `glossaryPage: true`. |
| `basePath` | `/glossary` | URL prefix for the pages. |
| `outDir` | `./dist/glossary` | CLI only. Where files are written. |

## `pagesOrigin`

Top-level, optional. The origin visitors use for the published pages when it is not the Worker: `https://example.com` once `/help/*`, `/glossary/*` and the agent files are routed to the Worker on the site's own domain. Links in `llms.txt`, `llms-full.txt`, `glossary.json`, the Markdown twins, the robots snippet and the admin's help and glossary links use it. The pages are served wherever the request arrives, and the help center keeps calling the Worker's own address for search, so leaving it unset keeps everything on the Worker URL. Set from the admin's Install page under "Where the pages live". Must be an origin only, no path: the folder comes from `help.basePath` and `glossaryPages.basePath`.

## `help`

| Key | Default | Meaning |
|---|---|---|
| `enabled` | true | Render the help center and enable `/search`. |
| `basePath` | `/help` | URL prefix. |
| `outDir` | `./dist/help` | CLI only. |
| `title` | `Help center` | Page heading and nav label. |
| `contactUrl` | none | Shown when a search finds nothing. |
| `searchLog` | `queries` | What `/search` writes to analytics: `queries` (the normalized question text), `counts` (hit or miss only), or `none`. |

## `personalization`

| Key | Default | Meaning |
|---|---|---|
| `enabled` | false | When false, `/decide` returns the plain framing without consulting profiles or models. |
| `abTest` | false | When true (and `enabled`), each session gets one random approved framing per term and no model is called. |

## `profiles`

An ordered list. The first profile whose rules all match a session wins. With no match, the visitor is treated as level 0.

```json
{
  "id": "returning-cart",
  "label": "Returning with abandoned cart",
  "rules": { "minVisits": 2, "cartState": "abandoned" },
  "personalizationLevel": 3,
  "preferredFraming": "resume"
}
```

Rule fields, all optional, all must hold when present:

| Field | Type | Matches when |
|---|---|---|
| `referrerIncludes` | string[] | the referrer hostname contains any entry, or an entry is `"*"` |
| `utmCampaignIncludes` | string[] | the campaign contains any entry, or `"*"` and any campaign is set |
| `minVisits` | number | visit count is at least this |
| `knownCustomer` | boolean | equals the hook value |
| `cartState` | `none` / `active` / `abandoned` | equals the hook value |
| `device` | `mobile` / `desktop` | viewport under 768px is mobile |

Terms also carry two per-word placement fields set from the review card: `mentions` (`first` or `all`, overriding the site default) and `excludePaths` (paths or globs where the term never gets a tooltip).

`personalizationLevel` is 0 to 3. See [personalization.md](personalization.md). `preferredFraming` is one of `plain`, `value`, `trust`, `tech`, `resume`.

## Example

`examples/tooltips-help.config.json` has every key filled in.
