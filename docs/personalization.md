# Personalization

## Framings

Every term has one definition and up to five framings of it, all generated at setup and reviewed by the owner:

| Framing | Written for |
|---|---|
| `plain` | a first-time visitor, simplest wording |
| `value` | why it matters to the visitor |
| `trust` | security, compliance, reliability the site actually states |
| `tech` | precise detail for a technical reader |
| `resume` | a returning visitor who has seen this before |

The prompt requires every framing to be factually identical to the definition, under `variantMaxChars`, and never to mention the visitor or personalization. Framings the owner turns off in the review UI are excluded from the bundle.

## Off by default

`personalization.enabled` is false in every default config. In that state `/decide` returns the `plain` framing for everyone and makes no model call. The site still gets tooltips, pages, help center, search, and analytics. Turning personalization on later changes nothing about the deck.

## Levels

Each profile has a `personalizationLevel`:

| Level | What `/decide` does |
|---|---|
| 0 | `plain` |
| 1 | the profile's `preferredFraming` |
| 2 | the in-browser logistic model's pick, if a trained model exists in KV and is confident; else level 1 |
| 3 | Clef-flash chooses among approved framings; cached 30 minutes per session shape; falls back to level 1 on error |

Visitors who match no profile are level 0.

## A/B mode

`personalization.abTest` true: each session gets one framing chosen by a stable hash of its session fields, so a visitor sees the same framing on every hover. No profiles, no model. Dwell and click rates per framing then appear under "Framing comparison" in stats. This is the cheapest way to learn whether framings matter on a given site before paying for decisions.

## What Clef does

Clef is a decision model: it takes a state and typed questions and returns a probability for each allowed answer. It cannot produce text. In this project it is used in two places:

- `/decide`, level 3: state is the compact session record plus short descriptions of each framing; questions are `framing` (choice over approved framings) and `show` (noul: would a tooltip help). A `show` probability under 0.35 suppresses the tooltip.
- `/search`: state is the visitor's question and the retrieved candidates; questions are `best` (choice over candidate ids) and `answered` (noul). Under 0.35 means "no answer", which is logged as `search_miss`.

Hosted Clef truncates long text state, so both call sites keep the state small and structured.

## The local model slot

Level 2 reads `local-model` from KV: `{ weights, bias, minConfidence }` for a multinomial logistic regression over the feature vector in `packages/worker/src/local-model.ts`. Nothing writes this key yet. The intended trainer reads the `show`, `dismiss`, and `click` data points, builds labels from dwell and clicks, fits per-framing weights, and uploads them. Until it exists, level 2 behaves like level 1.

## Privacy boundary

The session record is first-party and compact: visit count, pages this session, scroll position, device class, referrer hostname, campaign, and two booleans the site supplies through hooks. No ids, no cookies read, nothing joined across sites. See [security-and-privacy.md](security-and-privacy.md).
