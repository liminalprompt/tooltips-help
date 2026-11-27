import { renderGlossaryFiles, renderHelpFiles, renderAgentFiles, customCssTemplate, DEFAULT_BRAND, type Bundle, type Faq, type Term, type SiteBrand, type OutFile } from "@tooltips-help/core";
import type { Env } from "./env.js";
import { getConfig, getState, setJob, setState } from "./state.js";

/**
 * Publish = what the CLI's build + deploy did, inside the account:
 *   reviewed state -> bundle in KV, pages in KV, items in AI Search.
 * Nothing leaves the account and there is no deploy step.
 */
export async function publish(env: Env, origin: string): Promise<{ terms: number; faqs: number; pages: number }> {
  const cfg = await getConfig(env);
  if (!cfg) throw new Error("No site configured.");
  await setJob(env, "publish", { status: "running", message: "Building", done: 0, total: 3 });

  const terms = ((await getState<Term[]>(env, "terms")) ?? []).filter((t) => t.approved);
  const faqs = ((await getState<Faq[]>(env, "faqs")) ?? []).filter((f) => f.approved);
  if (!terms.length) throw new Error("No approved words yet. Review first.");

  const bundle: Bundle = {
    version: 1,
    generatedAt: new Date().toISOString(),
    siteName: cfg.site.name ?? new URL(cfg.site.url).hostname,
    terms: terms.map((t) => ({ ...t, variants: t.variants.filter((v) => v.approved) })),
    faqs,
    perPageCap: cfg.generation.perPageCap,
    mentions: cfg.generation.mentions,
    excludePaths: cfg.placement.excludePaths,
    skipSensitivePages: cfg.placement.skipSensitivePages,
    glossaryBase: cfg.glossaryPages.enabled ? cfg.glossaryPages.basePath : undefined,
    personalization: cfg.personalization,
    profiles: cfg.profiles,
    help: cfg.help.enabled ? { basePath: cfg.help.basePath, title: cfg.help.title, contactUrl: cfg.help.contactUrl, searchLog: cfg.help.searchLog } : undefined,
    agents: cfg.agents.enabled ? { summary: cfg.agents.summary, signals: cfg.agents.signals } : undefined,
    siteUrl: cfg.site.url,
  };
  await setJob(env, "publish", { message: "Writing pages", done: 1, total: 3 });

  // Pages are served by this Worker at their paths. custom.css is created once and kept.
  const brand = (await getState<SiteBrand>(env, "brand")) ?? DEFAULT_BRAND(bundle.siteName);
  const files: OutFile[] = [];
  if (cfg.glossaryPages.enabled) files.push(...renderGlossaryFiles(bundle, brand, cfg.glossaryPages.basePath, cfg.help.enabled ? { helpBase: cfg.help.basePath, helpTitle: cfg.help.title } : {}));
  if (cfg.help.enabled) files.push(...renderHelpFiles(bundle, brand, { basePath: cfg.help.basePath, title: cfg.help.title, contactUrl: cfg.help.contactUrl, glossaryBase: cfg.glossaryPages.enabled ? cfg.glossaryPages.basePath : undefined, scriptSrc: `${origin}/tooltips-help.js`, endpoint: origin }));
  // Links inside the agent files point at wherever the pages are public: the site's own domain when routed there, else this Worker.
  const pagesOrigin = (cfg.pagesOrigin ?? origin).replace(/\/$/, "");
  if (cfg.agents.enabled) files.push(...renderAgentFiles(bundle, { origin: pagesOrigin, siteUrl: cfg.site.url, helpBase: cfg.help.enabled ? cfg.help.basePath : undefined, glossaryBase: cfg.glossaryPages.enabled ? cfg.glossaryPages.basePath : undefined, summary: cfg.agents.summary }));
  const oldIndex = (await env.CACHE.get<string[]>("pages:index", "json")) ?? [];
  for (const f of files) await env.CACHE.put(`page:${f.path}`, f.content, { metadata: { contentType: f.contentType } });
  for (const base of [cfg.glossaryPages.enabled ? cfg.glossaryPages.basePath : null, cfg.help.enabled ? cfg.help.basePath : null]) {
    if (!base) continue;
    const key = `page:${base}/custom.css`;
    if (!(await env.CACHE.get(key))) await env.CACHE.put(key, customCssTemplate("Your overrides."), { metadata: { contentType: "text/css" } });
  }
  const newIndex = files.map((f) => f.path);
  for (const stale of oldIndex.filter((p) => !newIndex.includes(p) && !p.endsWith("custom.css"))) await env.CACHE.delete(`page:${stale}`);
  await env.CACHE.put("pages:index", JSON.stringify(newIndex));
  // Tooltip links to glossary pages are absolute. They point at the site's own domain only once
  // this Worker is confirmed to answer there (routes added and working); until then, and whenever
  // pagesOrigin is unset, they point at the Worker, so installing the script before the routes
  // never produces dead links. Re-publishing after the routes go live flips them over.
  const probePath = cfg.help.enabled ? `${cfg.help.basePath}/` : cfg.glossaryPages.enabled ? `${cfg.glossaryPages.basePath}/` : null;
  let routed = false;
  if (cfg.pagesOrigin && probePath) routed = await pagesServedAt(pagesOrigin, probePath);
  bundle.pagesOrigin = routed ? pagesOrigin : undefined;
  await env.CACHE.put("bundle", JSON.stringify(bundle));
  await setState(env, "bundle", bundle);
  await setJob(env, "publish", { message: "Updating search", done: 2, total: 3 });

  if (cfg.help.enabled && env.HELP_SEARCH) await syncSearchItems(env, bundle);
  const where = cfg.pagesOrigin && !routed ? ` Pages address is ${pagesOrigin}, but ${probePath} there is not served by this Worker yet, so tooltip links use the Worker address. Add the routes, then publish again.` : "";
  await setJob(env, "publish", { status: "done", message: `Published ${terms.length} words, ${faqs.length} questions, ${files.length} pages.${where}`, done: 3, total: 3 });
  return { terms: terms.length, faqs: faqs.length, pages: files.length };
}

/** True when a GET of the page at the site's own origin comes back from this Worker (the page carries its Markdown twin link, which the site's own 404 page does not). */
async function pagesServedAt(origin: string, path: string): Promise<boolean> {
  try {
    const r = await fetch(`${origin}${path}?probe=${Date.now()}`, { headers: { "User-Agent": "tooltips-help/publish-probe" }, redirect: "follow" });
    if (!r.ok) return false;
    const html = await r.text();
    return html.includes('type="text/markdown"') && html.includes("tooltips-help.js");
  } catch { return false; }
}

/** One Markdown item per approved FAQ and term, named by id so search chunks map back. */
async function syncSearchItems(env: Env, bundle: Bundle): Promise<void> {
  const items = env.HELP_SEARCH!.items;
  const existing = new Map<string, string>();
  for (let page = 1; page < 50; page++) {
    const r = await items.list({ page, per_page: 50, source: "builtin" }).catch(() => ({ result: [] as Array<{ id: string; key: string }> }));
    for (const it of r.result ?? []) existing.set(it.key, it.id);
    if (!r.result?.length || r.result.length < 50) break;
  }
  const wanted = new Map<string, string>();
  for (const f of bundle.faqs) wanted.set(`${f.id}.md`, `# ${f.question}\n\nTopic: ${f.topic}\n\n${f.answer}`);
  for (const t of bundle.terms) wanted.set(`${t.id}.md`, `# ${t.term}\n\nAlso: ${t.aliases.join(", ")}\n\n${t.definition}`);
  for (const [key, content] of wanted) await items.upload(key, content);
  for (const [key, id] of existing) if (!wanted.has(key)) await items.delete(id).catch(() => {});
}
