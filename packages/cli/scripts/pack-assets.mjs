// Runs on pack (prepack, and postpack with --clean). Makes packages/cli installable on its own:
// bundles @tooltips-help/core into dist/bin.js and copies the runtime files the CLI reads from
// sibling packages in the repo into assets/. Run pnpm build at the repo root first.
import { build } from "esbuild";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";

const at = (p) => new URL(p, import.meta.url);
const pkg = JSON.parse(readFileSync(at("../package.json"), "utf8"));

if (process.argv.includes("--clean")) {
  // After pack: drop the copies and the bundle; the postpack script rebuilds dist with tsc.
  for (const p of ["../assets/", "../LICENSE", "../dist/"]) rmSync(at(p), { recursive: true, force: true });
  process.exit(0);
}

const need = {
  "../../client/dist/tooltips-help.js": "client",
  "../../worker/dist/index.js": "worker",
  "../../ui/public/index.html": "review UI",
  "../../core/src/prompts/digest.md": "prompts",
};
for (const [p, what] of Object.entries(need)) {
  if (!existsSync(at(p))) throw new Error(`Missing ${what} (${p}). Run pnpm build at the repo root before packing.`);
}

rmSync(at("../dist/"), { recursive: true, force: true });
await build({
  entryPoints: [new URL("../src/bin.ts", import.meta.url).pathname],
  outfile: new URL("../dist/bin.js", import.meta.url).pathname,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node18",
  // Runtime dependencies install from npm as usual; only the workspace package is bundled.
  external: Object.keys(pkg.dependencies),
  logLevel: "warning",
});

rmSync(at("../assets/"), { recursive: true, force: true });
mkdirSync(at("../assets/client/"), { recursive: true });
mkdirSync(at("../assets/worker/"), { recursive: true });
cpSync(at("../../ui/public/"), at("../assets/ui/"), { recursive: true });
cpSync(at("../../client/dist/tooltips-help.js"), at("../assets/client/tooltips-help.js"));
cpSync(at("../../worker/dist/index.js"), at("../assets/worker/index.js"));
cpSync(at("../../core/src/prompts/"), at("../assets/prompts/"), { recursive: true });
cpSync(at("../../../LICENSE"), at("../LICENSE"));
console.log("tooltips-help: bundled dist/bin.js and copied assets/ for packing");
