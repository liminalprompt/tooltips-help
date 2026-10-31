import type { Env } from "./env.js";
import { STATE_KEYS, defaultConfig, getConfig, getJob, getState, setConfig, setState, type StateKey } from "./state.js";
import { stats } from "./stats.js";
import { publish } from "./publish.js";
import { robotsSnippet, type Term } from "@tooltips-help/core";
import { zipFiles } from "./zip.js";
import { wordpressPlugin } from "./wp-plugin.js";

/**
 * JSON API behind /api/*, used by the review UI. Same shape as the CLI's local server
 * plus setup routes: site, crawl, generate, publish, status.
 * Protected by Cloudflare Access in front of the Worker, or ADMIN_PASSWORD as a fallback.
 */
export async function adminApi(req: Request, env: Env, url: URL, authVia: "access" | "cookie" | "secret" = "cookie"): Promise<Response> {
  const path = url.pathname.replace(/^\/api\//, "");
  const origin = url.origin;

  if (path.startsWith("state/")) {
    const key = path.slice(6) as StateKey;
    if (!STATE_KEYS.includes(key)) return json({ error: "unknown key" }, 404);
    if (req.method === "GET") return json((await getState(env, key)) ?? null);
    if (req.method === "PUT") { await setState(env, key, await req.json()); return json({ ok: true }); }
  }
  if (path === "config") {
    if (req.method === "PUT") { await setConfig(env, await req.json()); return json({ ok: true }); }
    return json(await getConfig(env));
  }
  if (path === "stats") {
    const s = await stats(env, Math.min(Number(url.searchParams.get("days") ?? 30), 90));
    return json(s ?? { error: "Analytics SQL binding not configured. Add [analytics] binding = \"ANALYTICS_SQL\" to wrangler.toml and redeploy." });
  }
  if (path === "status") {
    const cfg = await getConfig(env);
    const [pages, terms, faqs, bundle] = await Promise.all([getState<unknown[]>(env, "pages"), getState<unknown[]>(env, "terms"), getState<unknown[]>(env, "faqs"), env.CACHE.get("bundle")]);
    const [crawl, generate, pub] = await Promise.all([getJob(env, "crawl"), getJob(env, "generate"), getJob(env, "publish")]);
    const install = await env.CACHE.get<{ ok: boolean; checkedAt: string; reason: string }>("install:check", "json");
    // Where the public reaches the pages: the site's own domain when the owner routed the paths there, else this Worker.
    const pagesHome = (cfg?.pagesOrigin ?? origin).replace(/\/$/, "");
    return json({
      mode: "worker", origin,
      pagesOrigin: cfg?.pagesOrigin ?? null,
      auth: authVia,
      install,
      site: cfg?.site ?? null,
      counts: { pages: pages?.length ?? 0, terms: terms?.length ?? 0, faqs: faqs?.length ?? 0, published: !!bundle },
      jobs: { crawl, generate, publish: pub },
      search: !!env.HELP_SEARCH, analytics: !!env.ANALYTICS_SQL,
      snippet: `<script src="${origin}/tooltips-help.js" data-endpoint="${origin}" defer></script>`,
      helpUrl: cfg?.help.enabled ? `${pagesHome}${cfg.help.basePath}/` : null,
      glossaryUrl: cfg?.glossaryPages.enabled ? `${pagesHome}${cfg.glossaryPages.basePath}/` : null,
      agents: cfg?.agents.enabled ? {
        llms: `${pagesHome}/llms.txt`, llmsFull: `${pagesHome}/llms-full.txt`, feed: `${pagesHome}/glossary.json`,
        robots: robotsSnippet(pagesHome, cfg.agents.signals),
        signals: cfg.agents.signals,
        siteRoot: cfg.site.url ? new URL(cfg.site.url).origin : null,
      } : null,
    });
  }
  if (path === "site" && req.method === "POST") {
    const { url: siteUrl, maxPages } = (await req.json()) as { url: string; maxPages?: number };
    let u: URL;
    try { u = new URL(siteUrl.startsWith("http") ? siteUrl : `https://${siteUrl}`); } catch { return json({ error: "That doesn't look like a web address." }, 400); }
    const cfg = (await getConfig(env)) ?? defaultConfig(u.toString());
    cfg.site.url = u.toString(); cfg.site.name = u.hostname; if (maxPages) cfg.site.maxPages = maxPages;
    await setConfig(env, cfg);
    return json({ ok: true, site: cfg.site });
  }
  if (path === "crawl" && req.method === "POST") {
    const cfg = await getConfig(env);
    if (!cfg) return json({ error: "Set the site address first." }, 400);
    const running = await getJob(env, "crawl");
    if (running?.status === "running" && Date.now() - Date.parse(running.updatedAt) < 10 * 60_000) return json({ error: "A crawl is already running." }, 409);
    const inst = await env.CRAWL.create({ params: { siteUrl: cfg.site.url, maxPages: cfg.site.maxPages } });
    await env.CACHE.put("job:crawl", JSON.stringify({ name: "crawl", status: "running", message: "Starting", startedAt: new Date().toISOString(), updatedAt: new Date().toISOString(), instanceId: inst.id }));
    return json({ ok: true, id: inst.id });
  }
  if (path === "generate" && req.method === "POST") {
    const { quality, scope } = (await req.json().catch(() => ({}))) as { quality?: boolean; scope?: "all" | "stale" };
    if (scope === "stale") {
      const terms = (await getState<Term[]>(env, "terms")) ?? [];
      if (!terms.some((t) => t.variantsStale)) return json({ error: "No edited definitions to rewrite." }, 400);
    } else {
      const pages = await getState<unknown[]>(env, "pages");
      if (!pages?.length) return json({ error: "Crawl the site first." }, 400);
    }
    const inst = await env.GENERATE.create({ params: { quality: !!quality, scope: scope === "stale" ? "stale" : "all" } });
    await env.CACHE.put("job:generate", JSON.stringify({ name: "generate", status: "running", message: "Starting", startedAt: new Date().toISOString(), updatedAt: new Date().toISOString(), instanceId: inst.id }));
    return json({ ok: true, id: inst.id });
  }
  // Is the script tag on the owner's homepage? Fetches it and looks for tooltips-help.js.
  if (path === "check-install" && req.method === "POST") {
    const cfg = await getConfig(env);
    if (!cfg) return json({ ok: false, reason: "Set the site address first." });
    let result: { ok: boolean; reason: string };
    try {
      const r = await fetch(cfg.site.url, { redirect: "follow", headers: { "User-Agent": "tooltips.help check", Accept: "text/html" } });
      const html = (await r.text()).slice(0, 400_000);
      const has = /tooltips-help\.js/.test(html);
      const endpointOk = !has || html.includes(origin) || html.includes("data-endpoint=");
      result = has && endpointOk
        ? { ok: true, reason: `Found the script tag on ${cfg.site.url}.` }
        : has ? { ok: false, reason: "Found the script, but its data-endpoint does not point at this Worker." }
        : { ok: false, reason: r.ok ? `No tooltips-help.js on ${cfg.site.url} yet. Caches can take a few minutes.` : `${cfg.site.url} returned ${r.status}.` };
    } catch (e) { result = { ok: false, reason: `Could not reach ${cfg.site.url}: ${(e as Error).message}` }; }
    await env.CACHE.put("install:check", JSON.stringify({ ...result, checkedAt: new Date().toISOString() }));
    return json(result);
  }
  // One-file WordPress plugin: adds the script tag and redirects /llms.txt here.
  if (path === "wp-plugin" && req.method === "GET") {
    const cfg = await getConfig(env);
    const siteName = cfg?.site.name ?? "your site";
    const zip = zipFiles([{ name: "tooltips-help/tooltips-help.php", data: wordpressPlugin(origin, siteName) }]);
    return new Response(zip.buffer as ArrayBuffer, { headers: { "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="tooltips-help.zip"', "Cache-Control": "no-store" } });
  }
  // Does the owner's own domain serve llms.txt yet (redirect or copy)? Compared by the first line.
  if (path === "check-llms" && req.method === "POST") {
    const cfg = await getConfig(env);
    if (!cfg) return json({ ok: false, reason: "no site" });
    const root = new URL(cfg.site.url).origin;
    const ours = await env.CACHE.get("page:/llms.txt");
    if (!ours) return json({ ok: false, reason: "Publish first." });
    try {
      const r = await fetch(`${root}/llms.txt`, { redirect: "follow", headers: { "User-Agent": "tooltips.help check" } });
      if (!r.ok) return json({ ok: false, reason: `${root}/llms.txt returned ${r.status}.` });
      const body = (await r.text()).slice(0, 2000);
      const same = body.split("\n")[0].trim() === ours.split("\n")[0].trim();
      return json({ ok: same, reason: same ? `${root}/llms.txt is live and matches.` : `${root}/llms.txt exists but is a different file.` });
    } catch (e) { return json({ ok: false, reason: `Could not reach ${root}/llms.txt: ${(e as Error).message}` }); }
  }
  if (path === "publish" && req.method === "POST") {
    try { return json(await publish(env, origin)); }
    catch (e) { await env.CACHE.put("job:publish", JSON.stringify({ name: "publish", status: "error", message: (e as Error).message, startedAt: new Date().toISOString(), updatedAt: new Date().toISOString() })); return json({ error: (e as Error).message }, 400); }
  }
  return json({ error: "not found" }, 404);
}

/** Basic-auth fallback. Returns a 401 response when a password is set and missing, else null. */
export function adminGate(req: Request, env: Env): Response | null {
  if (!env.ADMIN_PASSWORD) return null;
  const h = req.headers.get("Authorization") ?? "";
  const ok = h.startsWith("Basic ") && atob(h.slice(6)).split(":").slice(1).join(":") === env.ADMIN_PASSWORD;
  return ok ? null : new Response("Sign in to the tooltips.help admin.", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="tooltips.help admin"' } });
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
