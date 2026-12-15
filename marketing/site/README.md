# marketing/site

The project's landing page (`index.html`) and its FAQ page (`faq.html`). Each is a self-contained static file with inline CSS, no build step and no frameworks. The lander is the page linked from the root [README](../../README.md). The fonts (Newsreader, IBM Plex Sans, IBM Plex Mono) load from Google Fonts and fall back to system faces offline.

## Serve it

Open `index.html` directly from the file system, or serve the folder with any static server:

```bash
cd marketing/site && python3 -m http.server 8000
```

Then visit <http://localhost:8000/>.

## Editing

The lander carries the pitch; the FAQ carries the detail. Every factual claim on either page comes from the root `README.md` or a file in `docs/` (`architecture.md`, `client.md`, `agents.md`, `configuration.md`, `limits-and-costs.md`, `personalization.md`, `security-and-privacy.md`, `worker.md`). When those change, update both pages. The two pages carry the same inline stylesheet; when you change one, copy the `<style>` block to the other. The screenshots in `img/` were rendered from the demo data in `examples/demo/.tooltips-help/` (example.com sample content, not a customer site). Keep "demo" or "sample data" in their captions. Internal links use `/faq` and `/` because `wrangler.toml` sets `html_handling = "auto-trailing-slash"`, which answers `/faq.html` with a redirect.

## Soft reveal (quiet preview)

The site is set up as a noindexed preview while the source repo is private and the CLI is not on npm. Status copy says what is true: the crawl and the glossary have been run against a live site and work; the tooltips are built but not yet fully tested on a live site.

There are no GitHub links, no Deploy to Cloudflare buttons and no working `npm i -g` line on purpose.

The contact address is `start@tooltips.help`, in the footer of both pages and in the Get started section of the home page. It stays when the repo goes public.

### Restore when the repo goes public

1. Header nav and footer: GitHub (`https://github.com/liminalprompt/tooltips-help`) and Docs (`https://github.com/liminalprompt/tooltips-help/tree/main/docs`).
2. FAQ: the docs link in the intro, the issues link (`https://github.com/liminalprompt/tooltips-help/issues`), the limits-and-costs and security-and-privacy doc links, and the source line under Known gaps.
3. Hero button: put Deploy to Cloudflare back, or keep "Read the FAQ" as primary and add Deploy next to it.
4. Get started: the Deploy image button. Both Deploy buttons must use the repo root URL, `https://deploy.workers.cloudflare.com/?url=https://github.com/liminalprompt/tooltips-help` (the old `/tree/main/packages/worker` URL is not deployable on its own).
5. After npm publish: put back `npm i -g tooltips-help` in the CLI answer and the CLI line on the home page.
6. Status line: rewrite with whatever the next live test shows (tooltips on a live site).

### Restore when the site should be indexed

7. Remove `<meta name="robots" content="noindex">` from the `<head>` of both `index.html` and `faq.html`.
8. `robots.txt` is `Disallow: /` for now. Change it to allow crawling and add `Sitemap: https://tooltips.help/sitemap.xml`. `sitemap.xml` is already in this folder for that day.

## Deploy

The folder deploys as a static-assets Worker named `tooltips` (see `wrangler.toml`). `.assetsignore` keeps the config and this README out of the served files.

```bash
cd marketing/site && npx wrangler deploy
```
