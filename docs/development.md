# Development

## Layout

```
packages/core     shared library (TypeScript, built with tsc to dist/)
packages/worker   Worker (esbuild bundle; wrangler dev for local)
packages/client   browser script (esbuild)
packages/ui       static admin UI (no build except copying the Polaris token sheet)
packages/cli      Node CLI (tsc)
examples/         a full config and a demo state folder for the review UI
docs/             these files
```

Package manager is pnpm with a workspace. Node 22 is what the repo has been built with; 18 or newer should work.

## Build

```bash
pnpm install
pnpm -r build          # core first (tsc), then the rest in dependency order
pnpm -r typecheck
```

Build order matters once: `worker` and `cli` import `@tooltips-help/core` from its `dist/`, so a fresh clone needs `pnpm -r build` before `typecheck` passes for those two.

Individual builds:

- `packages/core`: `tsc`.
- `packages/client`: `esbuild src/index.ts --bundle --minify --format=iife`.
- `packages/ui`: `node scripts/polaris.mjs` copies the light-theme `:root` block from `@shopify/polaris-tokens` into `public/polaris.css`. That file is gitignored and regenerated.
- `packages/worker`: `node scripts/assets.mjs` copies `ui/public` to `assets/admin/` and the client bundle to `assets/tooltips-help.js` (both gitignored), then esbuild with `--external:cloudflare:workers --loader:.md=text`.
- `packages/cli`: `tsc`.

## Run the admin UI without a crawl

```bash
cd examples/demo
node ../../packages/cli/dist/bin.js review
# http://localhost:4848
```

The demo state is six made-up terms and two FAQs in `examples/demo/.tooltips-help/`.

## Run the Worker locally

```bash
cd packages/worker
pnpm build
npx wrangler dev --port 8787 --local
```

Then `http://localhost:8787/admin/`. The first visit asks you to set a password, same as production. KV, Workflows, and assets run locally. With `--local`, the `AI` binding throws when called, so Generate fails fast (and says so on the Setup tab); the crawl, review, publish, pages, auth, install check, and plugin download all work. Without `--local`, wrangler tries to open a remote preview session for the AI binding, which does not currently start for this Worker's binding set; use the CLI with a token if you need to run Generate from a laptop.

Useful during dev: `wrangler dev` exposes a local explorer at `/cdn-cgi/local/explorer/api` for inspecting KV and Workflow instances.

## Tests

There is no automated test suite yet. What has been verified by hand is listed in the top-level README under Status. The first tests worth writing:

- `core/ranking`: `scoreTerm`, `suggestGlossarySize`, `pickTermsForPage` with fixtures.
- `core/pipeline`: `buildCandidates` and `findSentence` on a small page set.
- `worker/rules`: `matchProfile` against a table of sessions and profiles.
- `worker/search`: the no-model shortcut thresholds.
- `client/scan`: DOM wrapping with the skip list and the per-page cap, in jsdom.

## Conventions

- Plain English in UI copy and docs. No exclamation marks, no "simply".
- Color in the admin UI comes from Polaris tokens through the aliases at the top of `packages/ui/public/app.css`. Do not add hex values there.
- Anything a visitor can read must have been approved in the review UI. Models write at setup time only.
- New state goes in KV under `state:<name>` and in `.tooltips-help/<name>.json` with the same shape, and the key is added to `STATE_KEYS` in both `worker/src/state.ts` and `cli/src/commands/review.ts`.

## Releasing

Not set up yet. The plan: version the five packages together, publish `tooltips-help` (the CLI) to npm, and tag the repo so the Deploy to Cloudflare button points at a known commit. The button needs the repository to be public or connected to the deploying account.
