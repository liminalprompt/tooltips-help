# The client script

Source: `packages/client/src`. Built with esbuild to one IIFE, about 25 KB minified, served by the Worker at `/tooltips-help.js`.

## Install

```html
<script src="https://<worker-host>/tooltips-help.js" data-endpoint="https://<worker-host>" defer></script>
```

`data-endpoint` is the Worker origin. The script does nothing without it and logs a warning.

### Content-Security-Policy

A site with a strict CSP needs to allow the Worker origin in two directives, and inline styles in a third:

```
script-src  'self' https://tooltips-help.<you>.workers.dev;
connect-src 'self' https://tooltips-help.<you>.workers.dev;
style-src   'self' 'unsafe-inline';
```

`script-src` covers the script tag, `connect-src` covers the fetches (`/bundle`, `/decide`, `/events`, and `/help-bundle` and `/search` on the help center page). The script injects one `<style>` element for the tooltip, so `style-src` must allow inline styles, unless the site uses nonces: put the same nonce on the script tag and the script copies it to that element, so `style-src` needs the nonce instead of `'unsafe-inline'`. Use the custom domain instead of the workers.dev name if you attached one. Pages served by the Worker itself (the help center and glossary) send no CSP.

## What it does on load

1. Reads or creates the session record in `localStorage` key `st:session`: visit count (a new visit after 30 minutes idle), pages this session, first referrer hostname, first `utm_campaign`.
2. Injects a small stylesheet. If the script tag carries a CSP `nonce`, the stylesheet gets the same nonce, so a strict `style-src` policy accepts it.
3. If the page has an element with `data-st-help`, enters help-center mode (below).
4. Fetches `GET <endpoint>/bundle`. Stops here, wrapping nothing, when the current path matches a site-wide `excludePaths` entry or, with `skipSensitivePages` on, when the page has a password or card-number field.
5. Picks terms for this page: terms whose name or alias appears in the page text, sorted by score, capped at `perPageCap`.
6. Drops terms whose `excludePaths` match the current path (exact, or globs like `/blog/*`). Walks text nodes under `<main>` (or `<body>`) and wraps each picked term's first mention, or every mention when the term or the site default says `all`, in `<span class="st-term" role="button" tabindex="0" aria-expanded="false" aria-describedby="st-tip-<id>">`. It skips text inside `script`, `style`, `a`, `button`, `code`, `pre`, `h1` to `h3`, form controls, labels, and anything under `[data-st-skip]`.
7. Attaches a tooltip to each wrapped term.

Add `data-st-skip` to any element whose text should never be wrapped.

Which mentions get a tooltip is controlled per word on its review card ("first mention only", "every mention", or the site default) and site-wide on the Size tab (`generation.mentions`). Unticking a page in the card's "Where it shows" list adds that path to the word's `excludePaths`.

## Tooltip behavior

Positioning is Floating UI (`computePosition` with `offset`, `flip`, `shift`, `arrow`, and `autoUpdate`). The tooltip element has `role="tooltip"` and the term's id.

Input modes are chosen once at load from `(hover: none), (pointer: coarse)`:

- **Mouse:** opens on `mouseenter` and focus, closes when the pointer leaves both the word and the tooltip, or on Escape.
- **Keyboard:** focus opens. The tooltip is inserted right after the word in the DOM, so Tab moves from the word into the term link and the tooltip stays open; tabbing on past closes it. Escape closes and returns focus to the word.
- **Touch:** tap toggles. A tap anywhere outside the term and tooltip closes it. Only one tooltip is open at a time. Enter and Space toggle from a keyboard.

On first open the tooltip shows the default definition immediately, then calls `POST <endpoint>/decide` once per term per page load and swaps in the returned text. If the response has `show: false` the tooltip closes and will not reopen. The tooltip carries `data-framing` and `data-source` for debugging.

Width is capped at 300px or the viewport minus 24px.

## Session state sent to `/decide`

```json
{
  "element": "term-12",
  "visits": 3,
  "referrer": "google.com",
  "utmCampaign": "spring",
  "device": "desktop",
  "pagesThisSession": 2,
  "scrollPct": 40,
  "knownCustomer": false,
  "cartState": "abandoned",
  "path": "/pricing"
}
```

`knownCustomer` and `cartState` come only from hooks the site provides. The script never reads cookies.

## Hooks

Set before the script loads:

```html
<script>
  window.TooltipsHelp = {
    hooks: {
      knownCustomer: () => Boolean(window.currentUser),
      cartState: () => (window.cart?.abandoned ? "abandoned" : window.cart?.items ? "active" : "none"),
    },
  };
</script>
```

Both are optional and are called at hover time.

## Events

The script dispatches bubbling DOM events on the wrapped term:

- `st:dismiss` with `detail: { term, dwell, framing }` when a tooltip closes. `dwell` is milliseconds open.
- `st:click` with `detail: { term, framing }` when the term link in the tooltip is clicked.

The same events are batched and sent to `POST <endpoint>/events` every 15 seconds and on `pagehide` using `sendBeacon`, with the page path added. Nothing else is sent.

## Help-center mode

Triggered by an element with `data-st-help`. The generated help page has one; any page can add one.

Required inside it: a search input, either `[data-st-q]` or `input[type=search]`. Optional: a results container `[data-st-results]` (created after the input if missing) and `data-contact="<url>"` on the root for the no-answer message.

On input:

1. Lexical matching against `GET <endpoint>/help-bundle` runs in the browser and renders immediately. Title matches score higher than body matches.
2. After 350 ms idle and at least 3 characters, `POST <endpoint>/search` with the query and the lexical candidate ids. The response's `best` is shown first with a "Best match" label; `best: null` shows the no-answer message.
3. If the Worker is unreachable the lexical results stay.

Clicking a result that links to an in-page anchor opens the matching `<details>` element.

## Styling

The injected stylesheet is small and uses class names `st-term`, `st-tip`, `st-more`, `st-arrow`. Override them in the site's own CSS; the script's rules are not `!important`. On the generated help page the result classes are `results`, `hit`, `best`, `miss`, styled by `help.css` and overridable in `custom.css`.

## Interaction checks

`pnpm test` in `packages/client` runs `test/ux.mjs` with Playwright against `test/page.html`, which stubs the Worker. It checks wrapping and the cap, roles and `aria-expanded`, the term-link header and its accessible name, viewport fit, mouse open and close, keyboard open, Tab into the link, Escape returning focus, and on an emulated phone: tap to open, tap again to close, tap outside to close.

## Accessibility notes

Terms are focusable buttons with `aria-expanded`. Escape closes and returns focus. Focus outlines are not removed.

The tooltip is a small card: a header line with the term name, which is a link to the glossary page when one exists, and the definition under it. The link text is the term itself with an accessible name of "<term>, full definition", never a repeated "Learn more".

Roles follow the content. A text-only popup is a real `role="tooltip"` referenced by `aria-describedby`. A popup that contains the glossary link is a disclosure panel instead: `role="group"` labeled with the term, and the word carries `aria-controls` pointing at it, alongside `role="button"` and `aria-expanded`. `role="tooltip"` must not contain interactive content, so the two cases get different semantics.
