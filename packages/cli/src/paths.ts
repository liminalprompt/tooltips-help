import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Where the CLI finds the files it ships to users: the review UI, the client script and the Worker.
 * In the monorepo it reads the sibling packages, so a rebuild shows up without packing. In an installed
 * package (npm i -g tooltips-help) it reads the copies under assets/, written by scripts/pack-assets.mjs.
 */
function packageRoot(): string {
  // dist/bin.js when bundled for npm, dist/paths.js from tsc: walk up to the folder with package.json.
  let dir = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(join(dir, "package.json"))) {
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return dir;
}

const root = packageRoot();
const inRepo = existsSync(join(root, "..", "..", "pnpm-workspace.yaml")) && existsSync(join(root, "..", "ui", "public"));

export const uiDir = inRepo ? join(root, "..", "ui", "public") : join(root, "assets", "ui");
export const clientScript = inRepo ? join(root, "..", "client", "dist", "tooltips-help.js") : join(root, "assets", "client", "tooltips-help.js");
export const workerScript = inRepo ? join(root, "..", "worker", "dist", "index.js") : join(root, "assets", "worker", "index.js");
