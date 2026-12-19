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

## Public site

The source repo is public at <https://github.com/liminalprompt/tooltips-help>, and the site is open to indexing.

- Header nav and footer on both pages link to GitHub (`https://github.com/liminalprompt/tooltips-help`).
- The home page hero and the Get started section have a Deploy to Cloudflare button. Both use the repo root URL, `https://deploy.workers.cloudflare.com/?url=https://github.com/liminalprompt/tooltips-help` (the old `/tree/main/packages/worker` URL is not deployable on its own).
- The FAQ links the source on GitHub in the review UI answer, and links issues (`https://github.com/liminalprompt/tooltips-help/issues`) and docs (`https://github.com/liminalprompt/tooltips-help/tree/main/docs`) under Known gaps.
- Neither page carries a robots meta tag. `robots.txt` allows crawling and points to `Sitemap: https://tooltips.help/sitemap.xml`.
- `llms.txt` links the GitHub repo and the Deploy to Cloudflare URL.
- The CLI is not on npm yet, so there is no working `npm i -g tooltips-help` line. After npm publish, put it back in the CLI answer and the CLI line on the home page.
- Status copy says what is true: the crawl and the glossary have been run against a live site and work; the tooltips are built but not yet fully tested on a live site. Rewrite it with whatever the next live test shows.
- The contact address is `start@tooltips.help`, in the footer of both pages and in the Get started section of the home page.

## Deploy

The folder deploys as a static-assets Worker named `tooltips` (see `wrangler.toml`). `.assetsignore` keeps the config and this README out of the served files.

```bash
cd marketing/site && npx wrangler deploy
```
