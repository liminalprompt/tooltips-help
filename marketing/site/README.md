# marketing/site

The project's landing page (`index.html`) and its FAQ page (`faq.html`). Each is a self-contained static file with inline CSS, no build step and no frameworks. The lander is the page linked from the root [README](../../README.md). The fonts (Newsreader, IBM Plex Sans, IBM Plex Mono) load from Google Fonts and fall back to system faces offline.

## Serve it

Open `index.html` directly from the file system, or serve the folder with any static server:

```bash
cd marketing/site && python3 -m http.server 8000
```

Then visit <http://localhost:8000/>.

## Editing

The lander carries the pitch; the FAQ carries the detail. Every factual claim on either page comes from the root `README.md` or a file in `docs/` (`architecture.md`, `client.md`, `agents.md`, `configuration.md`, `limits-and-costs.md`, `personalization.md`, `security-and-privacy.md`, `worker.md`). When those change, update both pages. The two pages carry the same inline stylesheet; when you change one, copy the `<style>` block to the other. The sample word, definition and sentence in the drawn tooltip and review card come from `examples/demo/.tooltips-help/terms.json`.

## Deploy

The folder deploys as a static-assets Worker named `tooltips` (see `wrangler.toml`). `.assetsignore` keeps the config and this README out of the served files.

```bash
cd marketing/site && npx wrangler deploy
```
