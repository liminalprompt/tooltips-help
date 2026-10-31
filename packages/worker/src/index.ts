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
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const cors = corsHeaders(req, env);
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });

    // Admin: UI assets and JSON API. Protected by Cloudflare Access when present, else by the
    // password the first visitor sets. See auth.ts.
    if (url.pathname === "/admin" || url.pathname.startsWith("/admin/") || url.pathname.startsWith("/api/")) {
      const authRes = await handleAuth(req, env, url);
      if (authRes) return authRes;
      const auth = await authState(req, env);
      if (!auth.ok) {
        if (url.pathname.startsWith("/api/")) return json({ error: auth.claimed ? "Sign in at /admin" : "Set a password at /admin first" }, 401, { "Cache-Control": "no-store" });
        return gatePage(auth.claimed);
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
    if (req.method === "GET" && (url.pathname.startsWith("/glossary") || url.pathname.startsWith("/help") || ROOT_FILES.has(url.pathname))) {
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
        glossaryBase: b.glossaryBase,
        terms: b.terms.map((t) => ({ id: t.id, term: t.term, aliases: t.aliases, definition: t.definition, score: t.score, slug: t.glossaryPage ? slug(t) : undefined, mentions: t.mentions, excludePaths: t.excludePaths?.length ? t.excludePaths : undefined })),
      };
      return json(client, 200, { ...cors, "Cache-Control": "public, max-age=300" });
    }

    if (url.pathname === "/decide" && req.method === "POST") {
      const s = (await req.json()) as SessionState & { path?: string };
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
      const events = (await req.json().catch(() => [])) as ClientEvent[];
      for (const e of events.slice(0, 200)) if (e?.term && e?.type) recordEvent(env, e);
      return new Response(null, { status: 204, headers: cors });
    }

    if (url.pathname === "/help-bundle" && req.method === "GET") {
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

    if (url.pathname === "/stats" && req.method === "GET") {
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

  const cacheKey = `decide:${term.id}:${s.visits}:${s.device}:${s.cartState ?? "none"}:${s.knownCustomer}:${s.referrer ?? ""}:${s.utmCampaign ?? ""}`;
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
