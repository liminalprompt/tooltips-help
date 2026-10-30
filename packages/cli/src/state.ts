import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { ConfigSchema, type Config } from "@tooltips-help/core";

/** All intermediate artifacts live in .tooltips-help/ so every step is resumable and inspectable. */
export const STATE_DIR = ".tooltips-help";
export const CONFIG_FILE = "tooltips-help.config.json";

export function loadConfig(): Config {
  if (!existsSync(CONFIG_FILE)) throw new Error(`No ${CONFIG_FILE}. Run: tooltips-help init <url>`);
  return ConfigSchema.parse(JSON.parse(readFileSync(CONFIG_FILE, "utf8")));
}

export function readState<T>(name: string): T | null {
  const p = join(STATE_DIR, `${name}.json`);
  return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as T) : null;
}

export function writeState(name: string, data: unknown): void {
  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(join(STATE_DIR, `${name}.json`), JSON.stringify(data, null, 2));
}

export function requireToken(cfg: Config): string {
  const token = process.env[cfg.cloudflare.tokenEnv];
  if (!token) throw new Error(`Set ${cfg.cloudflare.tokenEnv} to a Cloudflare API token with Workers AI access.`);
  return token;
}
