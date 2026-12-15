# Development

## Layout

```
packages/core     shared library (TypeScript, built with tsc to dist/)
packages/worker   Worker (esbuild bundle; wrangler dev for local)
packages/client   browser script (esbuild)
packages/ui       static admin UI (no build step)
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
- `packages/ui`: nothing to build. The Worker build copies `public/` into its assets folder.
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
pnpm build                            # from the repo root; wrangler.toml lives there too
npx wrangler dev --port 8787 --local
```

Then `http://localhost:8787/admin/`. The first visit asks you to set a password, same as production. KV, Workflows, and assets run locally. With `--local`, the `AI` binding throws when called, so Generate fails fast (and says so on the Install page); the crawl, review, publish, pages, auth, install check, and plugin download all work. Without `--local`, wrangler tries to open a remote preview session for the AI binding, which does not currently start for this Worker's binding set; use the CLI with a token if you need to run Generate from a laptop.

Useful during dev: `wrangler dev` exposes a local explorer at `/cdn-cgi/local/explorer/api` for inspecting KV and Workflow instances.

## Tests

`packages/client` has an interaction test: `pnpm test` there runs Playwright against a stubbed page (see client.md). Everything else is verified by hand so far. The next tests worth writing:

- `core/ranking`: `scoreTerm`, `suggestGlossarySize`, `pickTermsForPage` with fixtures.
- `core/pipeline`: `buildCandidates` and `findSentence` on a small page set.
- `worker/rules`: `matchProfile` against a table of sessions and profiles.
- `worker/search`: the no-model shortcut thresholds.

## Conventions

- Plain English in UI copy and docs. No exclamation marks, no "simply".
- Color in the admin UI comes from the variables in `:root` at the top of `packages/ui/public/app.css`. Do not add hex values below that block.
- Anything a visitor can read must have been approved in the review UI. Models write at setup time only.
- New state goes in KV under `state:<name>` and in `.tooltips-help/<name>.json` with the same shape, and the key is added to `STATE_KEYS` in both `worker/src/state.ts` and `cli/src/commands/review.ts`.

## Releasing

Only the CLI is published to npm, as the unscoped package `tooltips-help` (from `packages/cli`). The other packages stay private to the workspace: `@tooltips-help/core` is bundled into the CLI, and the files the CLI reads from sibling packages in the repo (the review UI from `packages/ui/public`, the client script, the Worker bundle and the prompts) are copied into the package's `assets/` folder. `packages/cli/scripts/pack-assets.mjs` does both as the `prepack` step and cleans up afterwards. The root `package.json` is named `tooltips-help-workspace` so it does not clash with the CLI's name; it is private and never published.

Publishing waits for Dan's yes. Until then, stop after step 3.

1. Set the same version in every `package.json` and in `.version()` in `packages/cli/src/bin.ts`.
2. Build and pack. Pack with pnpm, not npm: pnpm runs the prepack step and rewrites any `workspace:` ranges.

   ```bash
   pnpm install --frozen-lockfile && pnpm build && pnpm test
   cd packages/cli && pnpm pack --pack-destination /tmp/pack
   ```

3. Check the tarball before publishing:

   ```bash
   tar -xzOf /tmp/pack/tooltips-help-0.1.0.tgz package/package.json | grep -n 'workspace:'   # must print nothing
   tar -tzf /tmp/pack/tooltips-help-0.1.0.tgz   # dist/bin.js, assets/ui, assets/client, assets/worker, assets/prompts, LICENSE, README.md
   npm i -g /tmp/pack/tooltips-help-0.1.0.tgz --prefix /tmp/x
   mkdir /tmp/try && cd /tmp/try
   PATH=/tmp/x/bin:$PATH tooltips-help --help
   PATH=/tmp/x/bin:$PATH tooltips-help init https://example.com
   cp -r <repo>/examples/demo/.tooltips-help .
   PATH=/tmp/x/bin:$PATH tooltips-help build    # dist/bundle.json, dist/tooltips-help.js, dist/worker.js, no "not built yet" lines
   PATH=/tmp/x/bin:$PATH tooltips-help review   # http://localhost:4848 answers 200
   ```

   Run this check outside the repo (or with the clone moved) so nothing resolves from the sibling packages.
4. Publish (Dan): `cd packages/cli && pnpm publish`. `publishConfig.access` is already `public`.
5. Tag the commit `v0.1.0` and create a GitHub release from the tag, so the Deploy to Cloudflare button and the npm version point at the same commit. The button needs the repository to be public or connected to the deploying account.
