import type { Env } from "./env.js";
import { ConfigSchema, type Config } from "@tooltips-help/core";

/**
 * All admin state lives in KV under "state:*" and "config", mirroring the CLI's
 * .tooltips-help/*.json files so the same review UI works against either.
 */
export const STATE_KEYS = ["pages", "digests", "faqs", "terms", "candidates", "size-suggestion", "brand", "bundle"] as const;
export type StateKey = (typeof STATE_KEYS)[number];

export const getState = <T>(env: Env, key: StateKey) => env.CACHE.get<T>(`state:${key}`, "json");
export const setState = (env: Env, key: StateKey, value: unknown) => env.CACHE.put(`state:${key}`, JSON.stringify(value));

export async function getConfig(env: Env): Promise<Config | null> {
  const raw = await env.CACHE.get("config", "json");
  if (!raw) return null;
  const parsed = ConfigSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
export const setConfig = (env: Env, cfg: unknown) => env.CACHE.put("config", JSON.stringify(ConfigSchema.parse(cfg)));

/** A config with sensible defaults for the hosted admin. The account id is unused here: bindings replace it. */
export function defaultConfig(siteUrl: string): Config {
  return ConfigSchema.parse({
    site: { url: siteUrl, name: new URL(siteUrl).hostname, maxPages: 300 },
    cloudflare: { accountId: "bindings" },
    glossaryPages: { enabled: true },
    help: { enabled: true },
    profiles: [
      { id: "cold", label: "First visit from paid search", rules: { minVisits: 1, utmCampaignIncludes: ["*"] }, personalizationLevel: 0, preferredFraming: "plain" },
      { id: "returning-cart", label: "Returning with abandoned cart", rules: { minVisits: 2, cartState: "abandoned" }, personalizationLevel: 0, preferredFraming: "resume" },
      { id: "enterprise", label: "Enterprise evaluator", rules: { minVisits: 2, device: "desktop", knownCustomer: false }, personalizationLevel: 0, preferredFraming: "trust" },
    ],
  });
}

/** Progress record for a background job, read by the Setup tab. */
export interface Job { name: "crawl" | "generate" | "publish"; status: "running" | "done" | "error"; message: string; done?: number; total?: number; startedAt: string; updatedAt: string; instanceId?: string }
export const getJob = (env: Env, name: Job["name"]) => env.CACHE.get<Job>(`job:${name}`, "json");
export async function setJob(env: Env, name: Job["name"], patch: Partial<Job>): Promise<Job> {
  const prev = (await getJob(env, name)) ?? { name, status: "running" as const, message: "", startedAt: new Date().toISOString(), updatedAt: "" };
  const next: Job = { ...prev, ...patch, name, updatedAt: new Date().toISOString() };
  await env.CACHE.put(`job:${name}`, JSON.stringify(next));
  return next;
}
