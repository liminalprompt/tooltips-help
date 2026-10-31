import type { Env } from "./env.js";

/**
 * Admin protection without a terminal.
 *
 *   1. Cloudflare Access in front of the Worker. Accepted only when the runtime says Access ran
 *      (ctx.access, set by Cloudflare for Workers protected through the dashboard) or when the
 *      Cf-Access-Jwt-Assertion JWT verifies against the team's public keys with the configured
 *      audience (ACCESS_TEAM_DOMAIN + ACCESS_AUD). A bare header is never trusted: anyone can send one.
 *   2. Otherwise a password. The first visitor to /admin sets it ("claims" the admin); it is stored as a
 *      PBKDF2 hash in KV. Later visits log in and get a signed cookie for 30 days. The claim screen is
 *      open only for CLAIM_WINDOW after the Worker's first request, so a Worker that was deployed and
 *      forgotten cannot be claimed by whoever guesses its workers.dev name later.
 *   3. ADMIN_PASSWORD secret, if set, is also accepted as the password (kept for people who prefer wrangler).
 *
 * Until the admin is claimed, every /admin and /api request gets the claim screen. That is the whole point:
 * a freshly deployed Worker cannot be used by anyone until someone sets the password.
 */
const COOKIE = "th_admin";
const DAY = 86400;
/** How long after the Worker's first request the claim screen stays open. */
const CLAIM_WINDOW = 30 * 60;

export type AuthState = { ok: true; via: "access" | "cookie" | "secret" } | { ok: false; claimed: boolean; claimOpen: boolean };

export async function authState(req: Request, env: Env, ctx?: ExecutionContext): Promise<AuthState> {
  if (await accessOk(req, env, ctx)) return { ok: true, via: "access" };
  const claimed = !!(await env.CACHE.get("admin:password")) || !!env.ADMIN_PASSWORD;
  const cookie = parseCookie(req.headers.get("Cookie") ?? "")[COOKIE];
  if (cookie && (await verifySession(env, cookie))) return { ok: true, via: "cookie" };
  const basic = req.headers.get("Authorization") ?? "";
  if (env.ADMIN_PASSWORD && basic.startsWith("Basic ") && atob(basic.slice(6)).split(":").slice(1).join(":") === env.ADMIN_PASSWORD) return { ok: true, via: "secret" };
  return { ok: false, claimed, claimOpen: claimed ? false : await claimOpen(env) };
}

/**
 * The claim window opens at the Worker's first request (any route) and closes CLAIM_WINDOW later.
 * Reopen it by deleting KV key admin:boot, or skip it with ADMIN_PASSWORD or Cloudflare Access.
 */
export async function claimOpen(env: Env): Promise<boolean> {
  const boot = await env.CACHE.get("admin:boot");
  if (!boot) { await env.CACHE.put("admin:boot", String(Math.floor(Date.now() / 1000))); return true; }
  return Date.now() / 1000 - Number(boot) < CLAIM_WINDOW;
}

// ---- Cloudflare Access
async function accessOk(req: Request, env: Env, ctx?: ExecutionContext): Promise<boolean> {
  // Access enabled on the Worker from the dashboard: the runtime verified the identity before we ran.
  if (ctx?.access) return true;
  // Access as a self-hosted application in Zero Trust: verify the JWT ourselves.
  const token = req.headers.get("Cf-Access-Jwt-Assertion");
  if (!token || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return false;
  try { return await verifyAccessJwt(token, env.ACCESS_TEAM_DOMAIN, env.ACCESS_AUD); } catch { return false; }
}

type Jwk = JsonWebKey & { kid?: string };
let jwksCache: { domain: string; keys: Jwk[]; at: number } | null = null;

async function verifyAccessJwt(token: string, teamDomain: string, aud: string): Promise<boolean> {
  const issuer = teamDomain.startsWith("http") ? teamDomain.replace(/\/$/, "") : `https://${teamDomain}`;
  const [h, p, sig] = token.split(".");
  if (!h || !p || !sig) return false;
  const header = JSON.parse(new TextDecoder().decode(unb64(h))) as { alg?: string; kid?: string };
  if (header.alg !== "RS256") return false;
  const payload = JSON.parse(new TextDecoder().decode(unb64(p))) as { aud?: string | string[]; iss?: string; exp?: number; nbf?: number };
  const now = Math.floor(Date.now() / 1000);
  if (payload.iss !== issuer) return false;
  if (!payload.exp || payload.exp < now) return false;
  if (payload.nbf && payload.nbf > now + 60) return false;
  const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!auds.includes(aud)) return false;

  const keys = await accessKeys(issuer);
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) return false;
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  return crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, unb64(sig), new TextEncoder().encode(`${h}.${p}`));
}

async function accessKeys(issuer: string): Promise<Jwk[]> {
  if (jwksCache && jwksCache.domain === issuer && Date.now() - jwksCache.at < 3600_000) return jwksCache.keys;
  const r = await fetch(`${issuer}/cdn-cgi/access/certs`, { cf: { cacheTtl: 3600 } } as RequestInit);
  if (!r.ok) throw new Error(`certs ${r.status}`);
  const { keys } = (await r.json()) as { keys: Jwk[] };
  jwksCache = { domain: issuer, keys, at: Date.now() };
  return keys;
}

export async function handleAuth(req: Request, env: Env, url: URL): Promise<Response | null> {
  const path = url.pathname.replace(/^\/api\/auth\//, "");
  if (!url.pathname.startsWith("/api/auth/")) return null;
  if (req.method !== "POST") return json({ error: "POST" }, 405);
  const body = (await req.json().catch(() => ({}))) as { password?: string };
  const pw = (body.password ?? "").trim();

  if (path === "claim") {
    if (await env.CACHE.get("admin:password")) return json({ error: "Already set. Log in instead." }, 409);
    if (!(await claimOpen(env))) return json({ error: "The claim window has closed. Delete the admin:boot key in KV to reopen it, set an ADMIN_PASSWORD secret, or put Cloudflare Access in front of /admin." }, 403);
    if (pw.length < 10) return json({ error: "Use at least 10 characters." }, 400);
    await env.CACHE.put("admin:password", await hashPassword(pw));
    await ensureSecret(env);
    return withSession(env, json({ ok: true }));
  }
  if (path === "login") {
    const stored = await env.CACHE.get("admin:password");
    const okStored = stored ? await verifyPassword(pw, stored) : false;
    const okSecret = !!env.ADMIN_PASSWORD && pw === env.ADMIN_PASSWORD;
    if (!okStored && !okSecret) { await new Promise((r) => setTimeout(r, 400)); return json({ error: "That password didn't match." }, 401); }
    await ensureSecret(env);
    return withSession(env, json({ ok: true }));
  }
  if (path === "logout") {
    const r = json({ ok: true });
    r.headers.append("Set-Cookie", `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
    return r;
  }
  return json({ error: "not found" }, 404);
}

/** The claim or login page, served in place of the admin until authenticated. Plain HTML, no assets needed. */
export function gatePage(claimed: boolean, claimOpen = true): Response {
  if (!claimed && !claimOpen) {
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Claim window closed · tooltips.help</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f1f1f1;font:15px/1.5 -apple-system,Inter,system-ui,sans-serif;color:#303030}div{background:#fff;border:1px solid #e3e3e3;border-radius:12px;padding:28px;width:min(460px,92vw)}h1{font-size:20px;margin:0 0 8px}p{color:#616161;margin:0 0 12px}code{font-size:13px}</style></head><body>
<div><h1>No password was set in time</h1><p>This admin can be claimed only in the first 30 minutes after the Worker starts receiving requests. That window has closed.</p>
<p>To open the admin: in the Cloudflare dashboard, enable Cloudflare Access for this Worker (Settings &gt; Domains &amp; Routes), or set an <code>ADMIN_PASSWORD</code> secret, or delete the <code>admin:boot</code> key in the Worker's KV namespace and reload within 30 minutes.</p></div></body></html>`;
    return new Response(html, { status: 403, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  }
  const title = claimed ? "Sign in" : "Set a password for this admin";
  const hint = claimed
    ? "Enter the admin password you set when you first opened this page."
    : "You're the first person to open this admin. Choose a password now; it will be required from here on. If you'd rather use Cloudflare Access, set it up for /admin and /api and this screen goes away.";
  const action = claimed ? "login" : "claim";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · tooltips.help</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f1f1f1;font:15px/1.5 -apple-system,Inter,system-ui,sans-serif;color:#303030}
form{background:#fff;border:1px solid #e3e3e3;border-radius:12px;padding:28px 28px 22px;width:min(420px,92vw)}
h1{font-size:20px;font-weight:650;margin:0 0 8px}p{color:#616161;margin:0 0 18px}
input{width:100%;box-sizing:border-box;font:inherit;padding:10px 12px;border:1px solid #8a8a8a;border-radius:8px;margin-bottom:12px}
button{font:inherit;width:100%;padding:11px;border:0;border-radius:8px;background:#005bd3;color:#fff;font-weight:550;cursor:pointer}
.err{color:#8e0b21;min-height:1.4em;margin:8px 0 0;font-size:14px}</style></head><body>
<form id="f"><h1>${title}</h1><p>${hint}</p>
<input type="password" name="password" placeholder="Password" autocomplete="${claimed ? "current-password" : "new-password"}" minlength="10" required autofocus>
<button>${claimed ? "Sign in" : "Set password and continue"}</button><div class="err" id="e"></div></form>
<script>document.getElementById("f").onsubmit=async(e)=>{e.preventDefault();const r=await fetch("/api/auth/${action}",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({password:e.target.password.value})});const j=await r.json().catch(()=>({}));if(r.ok)location.replace("/admin/");else document.getElementById("e").textContent=j.error||"Something went wrong.";};</script>
</body></html>`;
  return new Response(html, { status: claimed ? 401 : 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

// ---- crypto helpers (Web Crypto only)
async function hashPassword(pw: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const bits = await pbkdf2(pw, salt);
  return `pbkdf2$${b64(salt)}$${b64(new Uint8Array(bits))}`;
}
async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [, s, h] = stored.split("$");
  if (!s || !h) return false;
  const bits = new Uint8Array(await pbkdf2(pw, unb64(s)));
  return timingSafeEqual(bits, unb64(h));
}
async function pbkdf2(pw: string, salt: Uint8Array): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt.buffer as ArrayBuffer, iterations: 100_000 }, key, 256);
}
async function ensureSecret(env: Env): Promise<string> {
  let s = await env.CACHE.get("admin:secret");
  if (!s) { s = b64(crypto.getRandomValues(new Uint8Array(32))); await env.CACHE.put("admin:secret", s); }
  return s;
}
async function sign(env: Env, payload: string): Promise<string> {
  const secret = await ensureSecret(env);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload))));
}
async function withSession(env: Env, res: Response): Promise<Response> {
  const exp = Math.floor(Date.now() / 1000) + 30 * DAY;
  const payload = `${exp}`;
  const token = `${payload}.${await sign(env, payload)}`;
  res.headers.append("Set-Cookie", `${COOKIE}=${token}; Path=/; Max-Age=${30 * DAY}; HttpOnly; Secure; SameSite=Lax`);
  return res;
}
async function verifySession(env: Env, token: string): Promise<boolean> {
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return false;
  if (Number(payload) < Date.now() / 1000) return false;
  const expect = await sign(env, payload);
  return timingSafeEqual(new TextEncoder().encode(expect), new TextEncoder().encode(sig));
}
function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0;
}
function parseCookie(h: string): Record<string, string> {
  return Object.fromEntries(h.split(";").map((p) => p.trim().split("=")).filter((kv) => kv.length === 2).map(([k, v]) => [k, decodeURIComponent(v)]));
}
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
