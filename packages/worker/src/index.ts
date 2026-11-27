import type { Bundle, ClientEvent, Decision, Framing, Profile, SessionState, Term } from "@tooltips-help/core";
import type { Env } from "./env.js";
import { matchProfile } from "./rules.js";
import { predict, type LocalModel } from "./local-model.js";
import { clefDecide } from "./clef.js";
import { recordDecision, recordEvent } from "./events.js";
import { stats } from "./stats.js";
import { helpSearch } from "./search.js";
import { adminApi } from "./admin.js";
import { authState, gatePage, handleAuth } from "./auth.js";
export { CrawlWorkflow, GenerateWorkflow } from "./workflows.js";

/**
 * Routes:
 *   GET  /bundle          -> client-safe subset of the reviewed bundle (no variants)
 *   POST /decide          -> { framing, show, text, source }
 *   POST /events          -> client feedback -> Analytics Engine data points
 *   GET  /stats?days=30   -> aggregates via Analytics SQL binding (501 if unbound)
 *   GET  /help-bundle     -> FAQs and terms for the help center's instant search
 *   POST /search          -> { q, candidates? } -> best answer among reviewed content, or null
 *   GET  /admin/*         -> review UI (static assets). Put Cloudflare Access in front.
 *   *    /api/*           -> admin JSON API (state, config, setup, publish)
 *   GET  /tooltips-help.js, /glossary/*, /help/*  -> published client script and pages
 *
 * Personalization is an add-on. With it off, every visitor gets the plain definition
 * and nothing is called. With abTest on, a random approved framing per session.
 * Otherwise, cheapest tier first: rules -> local model -> Clef-flash.
 */
export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const cors = corsHeaders(req, env);
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });

    // Per-visitor rate limit on the routes that cost money or write data, when the binding is configured.
    if (env.RATE_LIMIT && req.method === "POST" && (url.pathname === "/decide" || url.pathname === "/search" || url.pathname === "/events")) {
      const ip = req.headers.get("CF-Connecting-IP") ?? "unknown";
      const { success } = await env.RATE_LIMIT.limit({ key: `${url.pathname}:${ip}` });
      if (!success) return json({ error: "Too many requests" }, 429, { ...cors, "Retry-After": "60" });
    }

    // Admin: UI assets and JSON API. Protected by Cloudflare Access when present, else by the
    // password the first visitor sets. See auth.ts.
    if (url.pathname === "/admin" || url.pathname.startsWith("/admin/") || url.pathname.startsWith("/api/")) {
      const authRes = await handleAuth(req, env, url);
      if (authRes) return authRes;
      const auth = await authState(req, env, ctx);
      if (!auth.ok) {
        if (url.pathname.startsWith("/api/")) return json({ error: auth.claimed ? "Sign in at /admin" : "Set a password at /admin first" }, 401, { "Cache-Control": "no-store" });
        return gatePage(auth.claimed, auth.claimOpen);
      }
      if (url.pathname.startsWith("/api/")) return adminApi(req, env, url, auth.via);
      const assetPath = url.pathname === "/admin" || url.pathname === "/admin/" ? "/admin/index.html" : url.pathname;
      if (url.pathname === "/admin") return Response.redirect(`${url.origin}/admin/`, 301);
      return env.ASSETS.fetch(new Request(new URL(assetPath, url.origin), req));
    }
    if (url.pathname === "/tooltips-help.js") {
      const r = await env.ASSETS.fetch(req);
      return new Response(r.body, { status: r.status, headers: { ...Object.fromEntries(r.headers), ...cors, "Cache-Control": "public, max-age=3600" } });
    }
    // Published pages (glossary, help center, custom.css) and agent files live in KV.
    const ROOT_FILES = new Set(["/llms.txt", "/llms-full.txt", "/glossary.json"]);
    // Match whole path segments: "/help" and "/help/..." but not "/help-bundle", which is an API route below.
    const under = (base: string) => url.pathname === base || url.pathname.startsWith(`${base}/`);
    if (req.method === "GET" && (under("/glossary") || under("/help") || ROOT_FILES.has(url.pathname))) {
      const path = url.pathname.endsWith("/") ? `${url.pathname}index.html` : url.pathname;
      const hit = await env.CACHE.getWithMetadata<{ contentType?: string }>(`page:${path}`);
      if (hit.value != null) return new Response(hit.value, { headers: { "Content-Type": `${hit.metadata?.contentType ?? "text/html"}; charset=utf-8`, "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" } });
      if (!url.pathname.endsWith("/") && !/\.[a-z]+$/.test(url.pathname)) return Response.redirect(`${url.origin}${url.pathname}/`, 301);
      return new Response("Not published yet.", { status: 404 });
    }

    if (url.pathname === "/bundle" && req.method === "GET") {
      const b = await getBundle(env);
      if (!b) return json({ error: "no bundle" }, 404, cors);
      const client = {
        perPageCap: b.perPageCap,
        mentions: b.mentions ?? "first",
        excludePaths: b.excludePaths?.length ? b.excludePaths : undefined,
        skipSensitivePages: b.skipSensitivePages ?? true,
        // Absolute, so the link works wherever the script runs: the site's domain once routed, else this Worker.
        glossaryBase: b.glossaryBase ? `${b.pagesOrigin ?? url.origin}${b.glossaryBase}` : undefined,
        terms: b.terms.map((t) => ({ id: t.id, term: t.term, aliases: t.aliases, definition: t.definition, score: t.score, slug: t.glossaryPage ? slug(t) : undefined, mentions: t.mentions, excludePaths: t.excludePaths?.length ? t.excludePaths : undefined })),
      };
      return json(client, 200, { ...cors, "Cache-Control": "public, max-age=300" });
    }

    if (url.pathname === "/decide" && req.method === "POST") {
      const s = sanitizeSession(await req.json().catch(() => null));
      if (!s) return json({ error: "bad session" }, 400, cors);
      const b = await getBundle(env);
      const term = b?.terms.find((t) => t.id === s.element);
      if (!b || !term) return json({ error: "unknown term" }, 404, cors);
      const profiles = (b.profiles ?? []) as Profile[];
      const profile = matchProfile(s, profiles);
      const d = await decide(env, s, term, b, profile);
      recordDecision(env, s, d, s.path ?? "", profile?.id);
      const text = term.variants.find((v) => v.framing === d.framing && v.approved)?.text ?? term.definition;
      return json({ ...d, text }, 200, cors);
    }

    if (url.pathname === "/events" && req.method === "POST") {
      if (Number(req.headers.get("Content-Length") ?? 0) > 64_000) return json({ error: "too large" }, 413, cors);
      const raw = await req.json().catch(() => null);
      const events = Array.isArray(raw) ? (raw as ClientEvent[]) : [];
      if (!events.length) return new Response(null, { status: 204, headers: cors });
      // Only known term ids and event types are recorded, so the dataset cannot be filled with junk.
      const b = await getBundle(env);
      const known = new Set(b?.terms.map((t) => t.id) ?? []);
      for (const e of events.slice(0, 200)) {
        if (!e || typeof e !== "object" || typeof e.term !== "string" || !EVENT_TYPES.has(e.type) || !known.has(e.term)) continue;
        recordEvent(env, { type: e.type, term: e.term, framing: e.framing, source: typeof e.source === "string" ? e.source.slice(0, 32) : undefined, path: typeof e.path === "string" ? e.path : undefined, dwell: typeof e.dwell === "number" && isFinite(e.dwell) ? Math.max(0, Math.min(e.dwell, 600_000)) : undefined, query: typeof e.query === "string" ? e.query : undefined, t: Date.now() });
      }
      return new Response(null, { status: 204, headers: cors });
    }

    if ((url.pathname === "/help-bundle" || url.pathname === "/help-bundle/") && req.method === "GET") {
      const b = await getBundle(env);
      if (!b) return json({ error: "no bundle" }, 404, cors);
      return json({
        title: b.help?.title ?? "Help center",
        contactUrl: b.help?.contactUrl,
        faqs: b.faqs.map((f) => ({ id: f.id, question: f.question, answer: f.answer, topic: f.topic })),
        terms: b.terms.map((t) => ({ id: t.id, term: t.term, aliases: t.aliases, definition: t.definition, href: t.glossaryPage && b.glossaryBase ? `${b.glossaryBase}/${slug(t)}.html` : undefined })),
      }, 200, { ...cors, "Cache-Control": "public, max-age=300" });
    }

    if (url.pathname === "/search" && req.method === "POST") {
      const { q, candidates } = (await req.json().catch(() => ({}))) as { q?: string; candidates?: string[] };
      if (!q || q.trim().length < 2) return json({ error: "q required" }, 400, cors);
      const b = await getBundle(env);
      if (!b) return json({ error: "no bundle" }, 404, cors);
      return json(await helpSearch(env, b, q, candidates ?? []), 200, cors);
    }

    // Owner's analytics: same gate as the admin (cookie, Access, or ADMIN_PASSWORD via Basic auth).
    if (url.pathname === "/stats" && req.method === "GET") {
      const auth = await authState(req, env, ctx);
      if (!auth.ok) return json({ error: "Sign in at /admin, or use /api/stats from the admin" }, 401, { ...cors, "Cache-Control": "no-store" });
      const days = Math.min(Number(url.searchParams.get("days") ?? 30), 90);
      const s = await stats(env, days);
      if (!s) return json({ error: "ANALYTICS_SQL binding not configured; use `tooltips-help stats`" }, 501, cors);
      return json(s, 200, { ...cors, "Cache-Control": "private, max-age=60" });
    }

    // Root: on a custom domain like help.example.com, land on the help center once it is published.
    if (url.pathname === "/" && req.method === "GET") {
      const b = await getBundle(env);
      const target = b?.help?.basePath ?? (b?.glossaryBase ? b.glossaryBase : null);
      if (target) return Response.redirect(`${url.origin}${target}/`, 302);
      return new Response("tooltips.help is installed. Open /admin to set up your site.", { headers: cors });
    }
    return new Response("Not found", { status: 404, headers: cors });
  },
};

async function decide(env: Env, s: SessionState, term: Term, b: Bundle, profile: Profile | null): Promise<Decision> {
  if (!b.personalization?.enabled) return { framing: "plain", show: true, source: "default" };

  const approved = term.variants.filter((v) => v.approved).map((v) => v.framing);
  if (b.personalization.abTest) {
    // Deterministic per session so a visitor sees one framing consistently.
    const seed = hash(`${s.visits}:${s.device}:${s.referrer ?? ""}:${s.utmCampaign ?? ""}:${term.id}`);
    return { framing: approved[seed % approved.length] ?? "plain", show: true, source: "ab" };
  }

  const level = profile?.personalizationLevel ?? 0;
  if (level === 0) return { framing: "plain", show: true, source: "default" };

  let framing: Framing = profile?.preferredFraming ?? "plain";
  let source: Decision["source"] = "rules";
  if (level === 1) return { framing, show: true, source };

  const model = await env.CACHE.get<LocalModel>("local-model", "json");
  if (model) {
    const p = predict(model, s);
    if (p) { framing = p.framing; source = "local-model"; }
    if (level === 2) return { framing, show: true, source };
  }

  // Bucketed so visitor-supplied strings cannot mint unlimited keys and force a paid call each time.
  const visits = s.visits <= 2 ? String(s.visits) : s.visits <= 5 ? "3-5" : "6+";
  const cacheKey = `decide:${term.id}:${visits}:${s.device}:${s.cartState ?? "none"}:${s.knownCustomer}:${s.referrer ?? ""}:${s.utmCampaign ?? ""}`;
  const cached = await env.CACHE.get<Decision>(cacheKey, "json");
  if (cached) return cached;
  try {
    const c = await clefDecide(env, s, term);
    const d: Decision = { framing: c.framing, show: c.show, source: "clef", probabilities: c.probabilities };
    await env.CACHE.put(cacheKey, JSON.stringify(d), { expirationTtl: 60 * 30 });
    return d;
  } catch {
    return { framing, show: true, source };
  }
}

const EVENT_TYPES = new Set<ClientEvent["type"]>(["show", "dismiss", "click", "search", "search_miss"]);

/**
 * Shape and bound the visitor-supplied session before it reaches the cache key, the rules, or Clef.
 * Returns null when the body is not a session at all.
 */
function sanitizeSession(raw: unknown): (SessionState & { path?: string }) | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.element !== "string" || !r.element || r.element.length > 96) return null;
  const device = r.device === "mobile" ? "mobile" : "desktop";
  const num = (v: unknown, max: number) => (typeof v === "number" && isFinite(v) ? Math.max(0, Math.min(Math.floor(v), max)) : 0);
  const cartState = r.cartState === "active" || r.cartState === "abandoned" ? r.cartState : r.cartState === "none" ? "none" : undefined;
  const referrer = typeof r.referrer === "string" ? r.referrer.toLowerCase().replace(/[^a-z0-9.-]/g, "").slice(0, 64) || undefined : undefined;
  const utmCampaign = typeof r.utmCampaign === "string" ? r.utmCampaign.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40) || undefined : undefined;
  const profile = typeof r.profile === "string" ? r.profile.slice(0, 64) : undefined;
  const path = typeof r.path === "string" ? r.path.slice(0, 200) : undefined;
  return {
    element: r.element, profile, device, referrer, utmCampaign, cartState, path,
    visits: num(r.visits, 1000), pagesThisSession: num(r.pagesThisSession, 1000), scrollPct: num(r.scrollPct, 100),
    knownCustomer: r.knownCustomer === true,
  };
}

async function getBundle(env: Env): Promise<Bundle | null> {
  return env.CACHE.get<Bundle>("bundle", "json");
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return Math.abs(h >>> 0);
}

function slug(t: Term): string {
  return t.term.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
}

function corsHeaders(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get("Origin") ?? "";
  const allowed = env.ALLOWED_ORIGINS?.split(",").map((s) => s.trim());
  const ok = !allowed || allowed.includes(origin);
  return {
    "Access-Control-Allow-Origin": ok ? origin || "*" : "null",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    Vary: "Origin",
  };
}
