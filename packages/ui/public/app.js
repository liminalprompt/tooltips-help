// Admin UI. Reads and writes state through the local CLI API or the Worker's /api.
const api = {
  get: (k) => fetch(`/api/state/${k}`).then((r) => r.json()),
  put: (k, v) => fetch(k === "config" ? "/api/config" : `/api/state/${k}`, { method: "PUT", body: JSON.stringify(v) }),
  config: () => fetch("/api/config").then((r) => r.json()),
};
const $ = (s) => document.querySelector(s);
const status = (m) => ($("#status").textContent = m);
const MAX = 160;
const DEFAULT_EXCLUDES = ["/cart", "/checkout*", "/checkouts/*", "/account/*", "/my-account/*", "/login", "/wp-admin/*"];

let state = { terms: [], faqs: [], size: null, config: null, status: null, filter: "all", selected: null };

async function load() {
  [state.terms, state.faqs, state.size, state.config, state.status] = await Promise.all([
    api.get("terms"), api.get("faqs"), api.get("size-suggestion"), api.config(),
    fetch("/api/status").then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  state.terms ??= []; state.faqs ??= [];
  renderSiteBrand();
  const worker = state.status?.mode === "worker";
  if (worker) {
    $("#setup-steps").hidden = false;
    renderSetup();
    if (state.status.auth === "cookie") {
      const lo = $("#btn-logout"); lo.hidden = false;
      lo.onclick = async () => { await fetch("/api/auth/logout", { method: "POST" }); location.replace("/admin/"); };
    }
    const top = $("#btn-publish-top"); top.hidden = false; top.onclick = publishNow;
  }
  renderOverview(); renderSize(); renderTerms(); renderFaqs(); renderProfiles(); renderPrompts(); renderPersonalize(); renderMentionsDefault(); renderNever();
  if (window.renderDeck) window.renderDeck();
  updateStatus();
  const start = location.hash && document.getElementById(location.hash.slice(1)) ? location.hash : worker && !state.terms.length ? "#setup" : "#overview";
  showPage(start);
}

/** Show which site this admin is for: the logo the crawl found, or the hostname. */
async function renderSiteBrand() {
  const el = $("#site-brand");
  const url = state.config?.site?.url;
  if (!el || !url) return;
  let host; try { host = new URL(url).hostname.replace(/^www\./, ""); } catch { host = url; }
  el.href = url;
  el.textContent = host;
  el.hidden = false;
  const brand = await api.get("brand").catch(() => null);
  if (brand?.logoUrl) {
    const img = new Image();
    img.alt = host; img.src = brand.logoUrl;
    img.onload = () => { el.textContent = ""; el.append(img); };
  }
}

// Kept = the owner reached it and kept it. Generation sets approved: true as a default, so approved alone is not enough (same rule as isKept in core).
function isKept(item) { return item.approved === true && item.reviewed === true; }
function counts() {
  const kept = state.terms.filter(isKept).length;
  const unreviewed = state.terms.filter((t) => !t.reviewed).length;
  const faqs = state.faqs.filter(isKept).length;
  return { kept, unreviewed, faqs, skipped: state.terms.filter((t) => t.reviewed && !t.approved).length, faqsUnreviewed: state.faqs.filter((f) => !f.reviewed).length };
}
function updateStatus() {
  const c = counts();
  status(`${c.kept} of ${state.terms.length} kept · ${c.faqs} questions`);
  $("#nav-dot").hidden = !c.unreviewed;
  const top = $("#btn-publish-top");
  if (!top.hidden) { top.disabled = !c.kept; top.textContent = c.kept ? `Publish ${c.kept} words` : "Publish"; }
  renderOverview();
}

// Nav. Sub-pages (size, personalize, prompts) light up Install.
const PARENT = { "#size": "#setup", "#personalize": "#setup", "#prompts": "#setup" };
function showPage(hash) {
  if (!document.getElementById(hash.slice(1))) hash = "#overview";
  const navHash = PARENT[hash] || hash;
  document.querySelectorAll(".top nav a").forEach((x) => x.classList.toggle("on", x.getAttribute("href") === navHash));
  document.querySelectorAll(".page").forEach((p) => (p.hidden = "#" + p.id !== hash));
  if (hash === "#stats") renderStats();
  if (hash === "#deck" && window.growDef) requestAnimationFrame(window.growDef);
  currentHash = hash;
  if (location.hash !== hash) history.replaceState(null, "", hash);
  window.scrollTo(0, 0);
  requestAnimationFrame(() => window.scrollTo(0, 0));
  setTimeout(() => window.scrollTo(0, 0), 0);
}
addEventListener("load", () => setTimeout(() => window.scrollTo(0, 0), 0));
addEventListener("hashchange", () => { if (location.hash !== currentHash) showPage(location.hash || "#overview"); });
let currentHash = "";
document.addEventListener("click", (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (!a || a.getAttribute("href") === "#") return;
  e.preventDefault(); showPage(a.getAttribute("href"));
});

// Overview: one sentence about what to do next, then the numbers that matter.
function renderOverview() {
  const c = counts();
  const st = state.status;
  const worker = st?.mode === "worker";
  const site = st?.site?.url || state.config?.site?.url;
  const host = (() => { try { return new URL(site).hostname; } catch { return site || ""; } })();
  $("#ov-date").textContent = [new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }), host, worker && st.counts.published ? "published" : worker ? "not published yet" : null].filter(Boolean).join(" · ");
  const parts = [];
  if (!state.terms.length) parts.push(worker ? `Nothing to review yet. <a href="#setup">Crawl your site</a> to start.` : `Nothing to review yet. Run <code>tooltips-help crawl</code> and <code>generate</code>.`);
  else if (c.unreviewed) parts.push(`<a href="#deck">${c.unreviewed} ${c.unreviewed === 1 ? "word is" : "words are"}</a> waiting for review.`);
  else parts.push(`Every word is reviewed. <a href="#all">${c.kept} kept</a>, ${c.skipped} skipped.`);
  if (state.faqs.length) parts.push(`<a href="#faqs">${c.faqs} question${c.faqs === 1 ? "" : "s"}</a> ${c.faqs === 1 ? "is" : "are"} included.`);
  $("#ov-lede").innerHTML = parts.join(" ");
  const actions = [];
  if (c.unreviewed) actions.push(`<a class="btn ink" href="#deck">Start reviewing</a>`);
  if (c.kept && worker) actions.push(`<button class="btn ${c.unreviewed ? "" : "ink"}" onclick="publishNow()">Publish ${c.kept} words</button>`);
  if (st?.helpUrl && st.counts?.published) actions.push(`<a class="btn quiet" href="${st.helpUrl}" target="_blank" rel="noopener">Open the help center</a>`);
  $("#ov-actions").innerHTML = actions.join("");
  const stat = (k, v, d, small) => `<div class="stat"><h3>${k}</h3><div class="v ${small ? "small" : ""}">${v}</div><div class="d">${d}</div></div>`;
  const pagesCrawled = st?.counts?.pages ?? state.size?.pages ?? 0;
  const glossary = state.terms.filter((t) => isKept(t) && t.glossaryPage).length;
  $("#ov-stats").innerHTML = [
    stat("Words kept", c.kept, `${glossary} with their own page`),
    stat("Questions", c.faqs, `of ${state.faqs.length} found`),
    stat("Pages read", pagesCrawled, state.size ? `${state.size.candidates} words found` : "from the last crawl"),
    worker ? stat("Install", st.install ? (st.install.ok ? "Found" : "Missing") : "Unchecked", st.install ? st.install.reason : `<a href="#setup">Check my site</a>`, true)
           : stat("Mode", "Local", "<code>tooltips-help review</code>", true),
  ].join("");
}

// Setup steps (hosted admin only)
let pollTimer;
async function renderSetup() {
  const st = state.status;
  const site = $("#step-site"), crawl = $("#step-crawl"), pub = $("#step-publish");
  const set = (el, cls, stateText, note) => { el.classList.toggle("done", cls === "done"); el.querySelector("[data-state]").textContent = stateText || ""; if (note != null) el.querySelector("[data-note]").textContent = note; };

  $("#site-url").value = st.site?.url ?? "";
  set(site, st.site ? "done" : "", st.site ? "saved" : "", st.site ? `We read up to ${st.site.maxPages} pages, and recrawl for new words.` : "");
  $("#site-form").onsubmit = async (e) => {
    e.preventDefault();
    const r = await fetch("/api/site", { method: "POST", body: JSON.stringify({ url: $("#site-url").value }) }).then((r) => r.json());
    if (r.error) return set(site, "", "", r.error);
    await refreshStatus(); renderSetup(); renderOverview();
  };

  const j = st.jobs || {};
  const crawlJob = j.crawl, genJob = j.generate, pubJob = j.publish;
  const busy = crawlJob?.status === "running" || genJob?.status === "running";
  const bar = crawl.querySelector(".progress");
  const active = genJob?.status === "running" ? genJob : crawlJob?.status === "running" ? crawlJob : null;
  bar.hidden = !active;
  if (active && active.total) bar.querySelector("[data-bar]").style.width = `${Math.round(((active.done ?? 0) / active.total) * 100)}%`;
  set(crawl, st.counts.terms ? "done" : "",
    st.counts.terms ? `${st.counts.terms} words, ${st.counts.faqs} questions` : st.counts.pages ? `${st.counts.pages} pages read` : "",
    active ? active.message : genJob?.status === "error" ? `Generation failed: ${genJob.message}` : crawlJob?.status === "error" ? `Crawl failed: ${crawlJob.message}` : crawlJob?.status === "done" && !st.counts.terms ? `${crawlJob.message}. Now generate the cards.` : genJob?.status === "done" ? `${genJob.message}. Go to Review.` : "");
  $("#btn-crawl").disabled = !st.site || busy;
  $("#btn-generate").disabled = !st.counts.pages || busy;
  $("#btn-crawl").textContent = st.counts.pages ? "Crawl again" : "Crawl site";
  $("#btn-crawl").onclick = async () => { const r = await fetch("/api/crawl", { method: "POST" }).then((r) => r.json()); if (r.error) set(crawl, "", "", r.error); else startPolling(); };
  $("#btn-generate").onclick = async () => { const r = await fetch("/api/generate", { method: "POST", body: JSON.stringify({ quality: $("#opt-quality").checked }) }).then((r) => r.json()); if (r.error) set(crawl, "", "", r.error); else startPolling(); };

  const kept = counts().kept;
  set(pub, st.counts.published ? "done" : "", st.counts.published ? "live" : "", pubJob?.status === "error" ? pubJob.message : pubJob?.status === "done" ? pubJob.message : kept ? `${kept} words ready to publish.` : "");
  $("#btn-publish").disabled = !kept;
  $("#btn-publish").onclick = publishNow;
  $("#snippet-box").hidden = !st.counts.published;
  $("#snippet").textContent = st.snippet;
  $("#btn-copy").onclick = () => navigator.clipboard?.writeText(st.snippet).then(() => status("Copied."));
  // Export / import: the reviewed state as one file, so a Worker deployed in another Cloudflare
  // account (the site owner's, where routes on their zone can exist) picks up where this one left off.
  const TRANSFER_KEYS = ["config", "terms", "faqs", "brand", "candidates", "size-suggestion", "digests", "pages"];
  $("#btn-export").onclick = async () => {
    status("Exporting…");
    const entries = await Promise.all(TRANSFER_KEYS.map(async (k) => [k, k === "config" ? await api.config() : await api.get(k)]));
    const payload = { tooltipsHelpExport: 1, exportedAt: new Date().toISOString(), from: st.origin, site: st.site?.url, state: Object.fromEntries(entries) };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(payload)], { type: "application/json" }));
    a.download = `tooltips-help-export-${(st.site?.url || "site").replace(/^https?:\/\//, "").replace(/[^a-z0-9.]+/gi, "-").replace(/-+$/, "")}.json`;
    a.click(); URL.revokeObjectURL(a.href);
    status(`Exported ${entries.filter(([, v]) => v != null).length} parts.`);
  };
  $("#import-file").onchange = async (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    let data; try { data = JSON.parse(await file.text()); } catch { return status("That file is not a tooltips.help export."); }
    if (!data?.tooltipsHelpExport || !data.state) return status("That file is not a tooltips.help export.");
    const have = state.terms.length || state.faqs.length;
    if (have && !confirm(`Replace the ${state.terms.length} words and ${state.faqs.length} questions here with the export from ${data.site || data.from || "another Worker"}?`)) return;
    status("Importing…");
    for (const k of TRANSFER_KEYS) {
      const v = data.state[k]; if (v == null) continue;
      if (k === "config") { const cur = await api.config(); await api.put("config", { ...v, site: { ...v.site, url: cur?.site?.url || v.site?.url } }); }
      else await api.put(k, v);
    }
    status("Imported. Review if you like, then Publish.");
    setTimeout(() => location.reload(), 600);
  };
  $("#btn-handoff").onclick = () => {
    const md = handoffMarkdown(st);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
    a.download = `tooltips-help-handoff-${(st.site?.url || "site").replace(/^https?:\/\//, "").replace(/[^a-z0-9.]+/gi, "-").replace(/-+$/, "")}.md`;
    a.click(); URL.revokeObjectURL(a.href);
    navigator.clipboard?.writeText(md).catch(() => {});
    status("Handoff downloaded and copied.");
  };
  renderInstallCheck(st.install);
  $("#btn-check-install").onclick = async () => {
    $("#install-check").innerHTML = `<p class="mono dim">Checking…</p>`;
    const r = await fetch("/api/check-install", { method: "POST" }).then((r) => r.json());
    renderInstallCheck(r); await refreshStatus(); renderOverview();
  };
  $("#links").innerHTML = [st.helpUrl && `<a href="${st.helpUrl}" target="_blank" rel="noopener">help center</a>`, st.glossaryUrl && `<a href="${st.glossaryUrl}" target="_blank" rel="noopener">glossary</a>`].filter(Boolean).join(" · ");
  renderPagesHome(st);

  const ag = st.agents;
  const agStep = $("#step-agents");
  agStep.hidden = !ag;
  if (ag) {
    $("#agent-links").innerHTML = st.counts.published
      ? `<a href="${ag.llms}" target="_blank" rel="noopener">llms.txt</a> · <a href="${ag.llmsFull}" target="_blank" rel="noopener">llms-full.txt</a> · <a href="${ag.feed}" target="_blank" rel="noopener">glossary.json</a> · Markdown twins of every page`
      : "Files appear here after your first publish.";
    const host = ag.llms.replace(/^https?:\/\//, "").replace(/\/llms\.txt$/, "");
    $("#htaccess").textContent = `RewriteEngine On\nRewriteRule ^llms(-full)?\\.txt$ https://${host}/llms$1.txt [R=302,L]`;
    $("#robots").textContent = ag.robots;
    document.querySelectorAll("[data-signal]").forEach((sel) => {
      sel.value = ag.signals[sel.dataset.signal] || "unset";
      sel.onchange = async () => {
        state.config.agents = { ...(state.config.agents || {}), enabled: true, signals: { ...ag.signals, [sel.dataset.signal]: sel.value } };
        await api.put("config", state.config);
        await refreshStatus(); renderSetup(); status("Saved. Publish to update the files.");
      };
    });
    $("#btn-check-llms").onclick = async () => {
      $("#llms-check").textContent = "Checking…";
      const r = await fetch("/api/check-llms", { method: "POST" }).then((r) => r.json());
      $("#llms-check").textContent = r.reason;
    };
  }
  if (busy) startPolling(); else clearInterval(pollTimer);
}
/**
 * The handoff: everything the person who edits the site and the Cloudflare zone needs, in order,
 * built from this admin's state. The owner is often not that person, and the two pieces
 * (script tag; routes on the domain) can be done in either order without dead links.
 */
const RELAY_JS = `export default {
  async fetch(req) {
    const url = new URL(req.url);
    const upstream = new URL(url.pathname + url.search, "UPSTREAM");
    const r = await fetch(upstream, { headers: { "User-Agent": "tooltips-help-relay/1", Accept: req.headers.get("Accept") || "*/*" } });
    const h = new Headers(r.headers); h.delete("set-cookie");
    return new Response(r.body, { status: r.status, headers: h });
  },
};`;

function handoffMarkdown(st) {
  const cfg = state.config || {};
  const siteUrl = cfg.site?.url || st.site?.url || "";
  let host = ""; try { host = new URL(siteUrl).host; } catch {}
  const zone = host.split(".").slice(-2).join(".");
  const origin = st.origin;
  const help = cfg.help?.enabled !== false ? cfg.help?.basePath || "/help" : null;
  const gl = cfg.glossaryPages?.enabled ? cfg.glossaryPages.basePath || "/glossary" : null;
  const agents = cfg.agents?.enabled !== false;
  const pats = [help && `${help}/*`, gl && `${gl}/*`, ...(agents ? ["/llms.txt", "/llms-full.txt", "/glossary.json"] : [])].filter(Boolean);
  const pagesOrigin = cfg.pagesOrigin || "";
  const wantFolder = !!pagesOrigin;
  const kept = state.terms.filter(isKept).length, faqs = state.faqs.filter(isKept).length;
  const L = [];
  L.push(`# tooltips.help on ${host || siteUrl}: developer handoff`, "", `Generated ${new Date().toISOString().slice(0, 10)} from the admin at ${origin}/admin/.`, "");
  L.push("## What already exists", "", `- Worker: ${origin} (a Cloudflare Worker in the site owner's account). Admin at ${origin}/admin/, password-protected; ask the owner.`,
    `- Published: ${kept} words${gl ? " with glossary pages" : ""}, ${faqs} questions${help ? ", a help center with search" : ""}${agents ? ", and the files assistants read (/llms.txt, /llms-full.txt, /glossary.json)" : ""}.`,
    help ? `- See it now: ${origin}${help}/` : "", "- You do not need to deploy anything. Both steps below are settings on the site and in the Cloudflare dashboard.", "");
  L.push("## Piece 1: the tooltips (one script tag)", "", "Paste before the closing `</body>` tag of every page, or install the WordPress plugin from the admin's Install page, which adds it for you:", "", "```html", st.snippet || "", "```", "",
    `Then click "Check my site" on the admin's Install page, or just load a page and hover a defined word.`, "",
    "The script stays silent on cart, checkout, account, login and admin paths, and on any page with a password or card field. Links inside tooltips are absolute and work whether or not Piece 2 is done.", "");
  if (wantFolder && pats.length) {
    L.push(`## Piece 2: help center and glossary as folders on ${host}`, "", `Goal: ${pagesOrigin}${help || gl}/ and the files at the root. The domain must be proxied through Cloudflare (orange cloud).`, "",
      `**Same account check.** Routes only work when the Worker and the ${zone} zone are in the same Cloudflare account. If the zone lives in a different account, pick one:`, "",
      `- *Relay (recommended, about 15 minutes, nothing moves).* In the zone's account create a Worker named \`tooltips-help-relay\` with the code below, then add the five routes to that Worker instead. It fetches the same path from ${origin} and returns it; the admin, the content and the costs stay where they are.`, "",
      "```js", RELAY_JS.replace("UPSTREAM", origin), "```", "",
      `- *Move.* The owner clicks "Export progress" on this Install page; you deploy tooltips.help in the zone's account (Deploy to Cloudflare button, or \`pnpm run deploy\` from the repo), open its /admin, set a password, click "Import progress" with that file, then Publish, and use that Worker's address from then on.`, "",
      `1. Cloudflare dashboard > Workers & Pages > the \`${origin.replace(/^https?:\/\//, "").split(".")[0]}\` Worker > Settings > Domains & Routes > Add > Route. Zone \`${zone}\`. Add each of these routes:`, "", "```",
      ...pats.map((p) => `${host}${p}`), "```", "",
      `   Use the \`${host}\` host exactly as written: it is the host the site answers on. Do not add \`${host}/*\`; that would hand the whole site to the Worker.`, "",
      `2. Open ${pagesOrigin}${help || gl}/ in a browser. It should be the ${help ? "help center" : "glossary"} with the site's logo, not the site's own 404 page.`, "",
      `3. In the admin, click Publish once more. Publish checks ${pagesOrigin}${help || gl}/, sees the Worker answering there, and switches every tooltip link and every link in llms.txt to ${host}. The publish status line says which address is in use.`, "",
      agents ? `4. Optional: the Install page shows a robots.txt snippet (content signals and a pointer to llms.txt) to add to the site's robots.txt. The tool never writes that file itself.` : "", "",
      "Undo: delete the routes. The site is back to exactly what it was.", "");
    L.push("Or, in the repo's wrangler.toml, the same routes as config:", "", "```toml", "routes = [", ...pats.map((p) => `  { pattern = "${host}${p}", zone_name = "${zone}" },`), "]", "```", "");
  } else {
    L.push("## Piece 2 (optional): pages on the site's own domain", "", `Today the help center and glossary live at ${origin}${help || gl || ""}/. To serve them as folders on ${host || "the site"} instead, enter the site address under "Where the pages live" on the admin's Install page; the routes to add appear there, and a new handoff will include them.`, "");
  }
  L.push("## If something looks wrong", "", "- Tooltips missing: view source and confirm the tag; check the browser console for errors.",
    "- Pages on the site show the site's 404: the route did not take; check the zone and the host.",
    "- Styles look stale right after a publish: hard refresh once; pages are cached for five minutes.", "");
  return L.filter((l) => l !== null && l !== undefined).join("\n");
}

/** "Where the pages live": optional site origin the help center, glossary and llms.txt are routed to. */
function renderPagesHome(st) {
  const box = $("#pages-home");
  box.hidden = !st.site;
  if (box.hidden) return;
  const cfg = state.config || {};
  const current = cfg.pagesOrigin || "";
  // The pages belong on the site that was crawled, so that address is the default; Save is one click.
  let siteOrigin = ""; try { siteOrigin = new URL(cfg.site?.url || st.site?.url || "").origin; } catch {}
  const input = $("#pages-input");
  input.value = current || siteOrigin;
  input.placeholder = siteOrigin || "https://example.com";
  $("#pages-clear").hidden = !current;
  const help = cfg.help?.enabled !== false ? cfg.help?.basePath || "/help" : null;
  const gl = cfg.glossaryPages?.enabled ? cfg.glossaryPages.basePath || "/glossary" : null;
  const agents = cfg.agents?.enabled !== false;
  const routes = $("#pages-routes");
  if (current) {
    const host = current.replace(/^https?:\/\//, "").replace(/\/$/, "");
    const zone = host.split(".").slice(-2).join(".");
    const pats = [help && `${help}/*`, gl && `${gl}/*`, ...(agents ? ["/llms.txt", "/llms-full.txt", "/glossary.json"] : [])].filter(Boolean);
    routes.hidden = false;
    routes.querySelector("code").textContent = `routes = [\n${pats.map((p) => `  { pattern = "${host}${p}", zone_name = "${zone}" },`).join("\n")}\n]`;
    $("#pages-note").textContent = `Links in llms.txt and the admin now use ${host}. The domain must be proxied through Cloudflare. Add these routes to wrangler.toml and redeploy, or add them under Settings > Domains and Routes. Publish again after changing this.`;
  } else {
    routes.hidden = true;
    $("#pages-note").textContent = `Pages are at ${st.origin}${help || ""}/. Enter your site address to serve them from a folder on your own domain instead.`;
  }
  $("#pages-form").onsubmit = async (e) => {
    e.preventDefault();
    const v = input.value.trim().replace(/\/$/, "");
    if (!v) return;
    let u; try { u = new URL(v); } catch { return status("That doesn't look like a web address."); }
    if (u.pathname !== "/") return status("Enter just the site address, like https://example.com. The folder comes from the help center's base path.");
    // Routes must match the host visitors actually use. If the crawl ran on www.example.com and
    // the owner typed example.com (or the other way round), use the crawled host.
    let siteHost = ""; try { siteHost = new URL(cfg.site?.url || "").host; } catch {}
    if (siteHost && u.host !== siteHost && u.host.replace(/^www\./, "") === siteHost.replace(/^www\./, "")) {
      u = new URL(`${u.protocol}//${siteHost}`);
      status(`Using ${siteHost}, the address your site answers on.`);
    }
    state.config.pagesOrigin = u.origin;
    await api.put("config", state.config);
    await refreshStatus(); renderSetup(); status("Saved. Publish to update the links.");
  };
  $("#pages-clear").onclick = async () => {
    delete state.config.pagesOrigin;
    await api.put("config", state.config);
    await refreshStatus(); renderSetup(); status("Saved. Publish to update the links.");
  };
}

function renderInstallCheck(r) {
  const el = $("#install-check");
  if (!r) return (el.innerHTML = "");
  const when = r.checkedAt ? ` · ${new Date(r.checkedAt).toLocaleString()}` : "";
  el.innerHTML = `<p class="mono dim" style="margin-bottom:4px">Checked${when}</p><div class="check"><span class="${r.ok ? "ok" : "warn"}" aria-hidden="true"></span><span>${esc(r.reason)}</span><span class="mono dim">${r.ok ? "ok" : ""}</span></div>`;
}
async function publishNow() {
  const pub = $("#step-publish");
  status("Publishing…");
  const r = await fetch("/api/publish", { method: "POST" }).then((r) => r.json());
  await refreshStatus(); renderSetup(); renderOverview();
  status(r.error ? r.error : "Published.");
  if (r.error && pub) pub.querySelector("[data-note]").textContent = r.error;
}
async function refreshStatus() { state.status = await fetch("/api/status").then((r) => r.json()); }
function startPolling() {
  clearInterval(pollTimer);
  pollTimer = setInterval(async () => {
    await refreshStatus();
    const j = state.status.jobs || {};
    const busy = j.crawl?.status === "running" || j.generate?.status === "running";
    if (!busy) { clearInterval(pollTimer); [state.terms, state.faqs, state.size] = await Promise.all([api.get("terms"), api.get("faqs"), api.get("size-suggestion")]); state.terms ??= []; state.faqs ??= []; renderSize(); renderTerms(); renderFaqs(); if (window.renderDeck) window.renderDeck(); updateStatus(); }
    renderSetup();
  }, 3000);
}

// Never show on: site-wide path exclusions and the sensitive-page guard.
function renderNever() {
  const list = $("#never-list"), note = $("#never-note"), sens = $("#never-sensitive");
  if (!state.config) { list.innerHTML = ""; note.textContent = "No config file yet."; return; }
  const p = state.config.placement ?? {};
  const paths = p.excludePaths ?? DEFAULT_EXCLUDES;
  list.innerHTML = paths.map((x, i) => `<span class="tag" role="listitem">${esc(x)}<button type="button" data-rm="${i}" aria-label="Remove ${esc(x)}">×</button></span>`).join("") || `<span class="mono dim">None. Tooltips may appear on every path.</span>`;
  sens.checked = p.skipSensitivePages !== false;
  const save = (next) => {
    state.config.placement = { excludePaths: paths, skipSensitivePages: sens.checked, ...next };
    api.put("config", state.config).then(() => { note.textContent = state.status?.mode === "worker" ? "Saved. Publish to apply." : "Saved. Run build and deploy to apply."; renderNever(); });
  };
  list.querySelectorAll("[data-rm]").forEach((b) => (b.onclick = () => save({ excludePaths: paths.filter((_, i) => i !== Number(b.dataset.rm)) })));
  $("#never-form").onsubmit = (e) => {
    e.preventDefault();
    const inp = $("#never-input");
    let v = inp.value.trim();
    if (!v) return;
    if (!v.startsWith("/")) v = "/" + v;
    inp.value = "";
    if (paths.includes(v)) return;
    save({ excludePaths: [...paths, v] });
  };
  sens.onchange = () => save({});
  const sl = $("#search-log-sel");
  sl.value = state.config.help?.searchLog || "queries";
  sl.onchange = () => {
    state.config.help = { ...(state.config.help || {}), searchLog: sl.value };
    api.put("config", state.config).then(() => { $("#search-log-note").textContent = state.status?.mode === "worker" ? "Saved. Publish to apply." : "Saved. Run build and deploy to apply."; });
  };
}

function renderSize() {
  const s = state.size;
  const table = $("#size-table");
  if (!s) {
    table.innerHTML = "<tr><td>No crawl yet.</td><td></td></tr>";
    $("#size-apply").disabled = true;
    return;
  }
  const slider = $("#size-slider"), out = $("#size-out"), note = $("#size-note");
  const kept = counts().kept;
  slider.max = Math.max(s.candidates, 10);
  slider.value = kept || s.suggested;
  out.textContent = slider.value;
  $("#size-reasoning").textContent = s.reasoning.join(" ");
  const draw = (n) => {
    const chosen = [...state.terms].sort((a, b) => b.score - a.score).slice(0, n);
    const cov = Math.min(100, Math.round((chosen.reduce((a, t) => a + t.stats.pagesSeen, 0) / Math.max(s.pages * 2, 1)) * 100));
    table.innerHTML = [
      ["Pages crawled", s.pages],
      ["Words found", s.candidates],
      ["On 3 or more pages", s.candidatesOnThreePlusPages],
      ["Suggested", s.suggested],
      ["Kept now", kept],
      ["Coverage at this target", cov + "% of pages"],
    ].map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("");
    note.textContent = n === kept ? "" : `Applying keeps the ${n} strongest words and skips the rest.`;
  };
  draw(Number(slider.value));
  slider.oninput = () => { out.textContent = slider.value; draw(Number(slider.value)); };
  $("#size-apply").disabled = false;
  $("#size-apply").onclick = () => {
    const n = Number(slider.value);
    state.terms.sort((a, b) => b.score - a.score).forEach((t, i) => { t.approved = i < n; t.reviewed = true; });
    api.put("terms", state.terms).then(() => { note.textContent = `Applied. ${n} words kept.`; renderTerms(); renderSize(); updateStatus(); if (window.renderDeck) window.renderDeck(); });
  };
}

function renderMentionsDefault() {
  const sel = $("#mentions-default");
  if (!sel || !state.config) return;
  sel.value = state.config.generation?.mentions || "first";
  sel.onchange = () => { state.config.generation = { ...(state.config.generation || {}), mentions: sel.value }; api.put("config", state.config).then(() => status("Saved. Publish to apply.")); if (window.renderDeck) window.renderDeck(); };
}

function includeToggle(on, label) {
  return `<button class="toggle ${on ? "on" : ""}" aria-pressed="${on}"><span class="dot" aria-hidden="true"></span>${on ? "Included" : "Excluded"}${label ? ` · ${label}` : ""}</button>`;
}

// Words: a table with a filter, and a drawer to edit the selected word.
const FILTERS = [["all", "All"], ["kept", "Kept"], ["new", "Unreviewed"], ["skipped", "Skipped"], ["stale", "Needs rewrite"]];
const termStatus = (t) => (!t.reviewed ? "new" : t.approved ? "kept" : "skipped");
function renderTerms() {
  const q = ($("#term-filter").value || "").toLowerCase();
  const list = $("#term-list");
  const tally = { all: state.terms.length, kept: 0, new: 0, skipped: 0, stale: 0 };
  for (const t of state.terms) { tally[termStatus(t)]++; if (t.variantsStale) tally.stale++; }
  $("#all-counts").textContent = `${tally.kept} kept · ${tally.new} unreviewed · ${tally.skipped} skipped · A to Z`;
  const genBusy = state.status?.jobs?.generate?.status === "running";
  const rewrite = tally.stale ? (state.status?.mode === "worker"
    ? `<button class="chip act" data-rewrite ${genBusy ? "disabled" : ""}>${genBusy ? "Rewriting…" : `Rewrite ${tally.stale} edited`}</button>`
    : `<span class="mono dim" style="margin-left:6px">run <code>tooltips-help generate --stale</code> to rewrite edited words</span>`) : "";
  $("#all-chips").innerHTML = FILTERS.filter(([k]) => k === "all" || tally[k]).map(([k, label]) => `<button class="chip ${state.filter === k ? "on" : ""}" data-f="${k}">${label} ${tally[k]}</button>`).join("") + rewrite;
  $("#all-chips").querySelectorAll("[data-f]").forEach((b) => (b.onclick = () => { state.filter = b.dataset.f; renderTerms(); }));
  const rw = $("#all-chips").querySelector("[data-rewrite]");
  if (rw) rw.onclick = async () => {
    rw.disabled = true; rw.textContent = "Rewriting…";
    const r = await fetch("/api/generate", { method: "POST", body: JSON.stringify({ scope: "stale", quality: $("#opt-quality")?.checked }) }).then((r) => r.json());
    if (r.error) { status(r.error); renderTerms(); } else { status("Rewriting framings for the edited words. The list updates when it finishes."); startPolling(); }
  };
  const shown = state.terms
    .filter((t) => t.term.toLowerCase().includes(q) || (t.aliases || []).some((a) => a.toLowerCase().includes(q)))
    .filter((t) => state.filter === "all" || (state.filter === "stale" ? t.variantsStale : termStatus(t) === state.filter))
    .sort((a, b) => a.term.localeCompare(b.term, undefined, { sensitivity: "base" }));
  if (!shown.length) {
    list.innerHTML = `<p class="dim" style="margin-top:16px">${state.terms.length ? "No words match." : "No words yet."}</p>`;
    $("#term-drawer").hidden = true;
    return;
  }
  const base = state.config?.glossaryPages?.basePath;
  list.innerHTML = `<table>
    <thead><tr><th>Word</th><th>Status</th><th>Definition</th><th class="num">Pages</th><th>Own page</th></tr></thead>
    <tbody>${shown.map((t) => {
      const s = termStatus(t);
      return `<tr class="click ${state.selected === t.id ? "sel" : ""} ${s === "skipped" ? "off" : ""}" data-id="${esc(t.id)}" tabindex="0" aria-selected="${state.selected === t.id}">
        <td class="w">${esc(t.term)}</td>
        <td><span class="st ${s === "new" ? "new" : ""}">${s === "new" ? "new" : s}${t.variantsStale ? " · rewrite" : ""}</span></td>
        <td class="def">${esc(t.definition)}</td>
        <td class="num">${t.stats.pagesSeen}</td>
        <td class="mono dim">${t.glossaryPage && base ? `${esc(base)}/${slugify(t.term)}` : "–"}</td>
      </tr>`; }).join("")}</tbody></table>`;
  list.querySelectorAll("tr[data-id]").forEach((tr) => {
    const open = () => { state.selected = tr.dataset.id; renderTerms(); };
    tr.onclick = open;
    tr.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } };
  });
  renderDrawer();
}
$("#term-filter").oninput = renderTerms;
function slugify(s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, ""); }

function renderDrawer() {
  const d = $("#term-drawer");
  const t = state.terms.find((x) => x.id === state.selected);
  if (!t) { d.hidden = true; return; }
  d.hidden = false;
  const s = termStatus(t);
  d.innerHTML = `
    <div class="title"><h2>${esc(t.term)}</h2><span class="st ${s === "new" ? "new" : ""}">${s}</span></div>
    <p class="mono dim" style="margin:4px 0 14px">${(t.aliases || []).length ? `also matches: ${t.aliases.map(esc).join(", ")}` : "no other spellings"} · ${t.stats.pagesSeen} page${t.stats.pagesSeen === 1 ? "" : "s"}</p>
    <section><h3>Definition</h3><textarea class="plain" rows="3" data-def aria-label="Definition for ${esc(t.term)}">${esc(t.definition)}</textarea>${t.variantsStale ? `<p class="mono dim" style="margin-top:8px">Edited since the framings were written. Use "Rewrite edited" above the list to refresh them.</p>` : ""}</section>
    <section><h3>Framings</h3>${(t.variants || []).map((v, i) => `
      <div class="frame ${v.approved ? "" : "off"}"><div class="fhead"><b>${esc(v.framing)}</b><label class="check" style="padding:0;font-size:12px"><input type="checkbox" data-vt="${i}" ${v.approved ? "checked" : ""}>included</label></div>
      <textarea class="plain" rows="2" data-v="${i}" aria-label="${esc(v.framing)} framing">${esc(v.text)}</textarea>
      <span class="chars ${v.text.length > MAX ? "over" : ""}">${v.text.length} / ${MAX}${v.text.length > MAX ? " · too long, will be cut" : ""}</span></div>`).join("")}</section>
    <section><label class="check"><input type="checkbox" data-gp ${t.glossaryPage ? "checked" : ""}>Own glossary page</label></section>
    <section class="row">
      ${isKept(t) ? `<button class="btn quiet" data-skip>Skip this word</button>` : `<button class="btn ink" data-keep>Keep this word</button>`}
      <button class="btn quiet" data-close>Close</button>
      <span class="mono dim" style="margin-left:auto">saves as you type</span>
    </section>`;
  const save = (redraw) => { api.put("terms", state.terms); updateStatus(); if (redraw) renderTerms(); if (window.renderDeck) window.renderDeck(); };
  d.querySelector("[data-def]").onchange = (e) => { t.definition = e.target.value; t.variantsStale = true; save(true); };
  d.querySelectorAll("[data-v]").forEach((ta) => (ta.onchange = (e) => { t.variants[ta.dataset.v].text = e.target.value; save(true); }));
  d.querySelectorAll("[data-vt]").forEach((cb) => (cb.onchange = () => { t.variants[cb.dataset.vt].approved = cb.checked; save(true); }));
  d.querySelector("[data-gp]").onchange = (e) => { t.glossaryPage = e.target.checked; save(true); };
  const keep = d.querySelector("[data-keep]"), skip = d.querySelector("[data-skip]");
  if (keep) keep.onclick = () => { t.approved = true; t.reviewed = true; save(true); };
  if (skip) skip.onclick = () => { t.approved = false; t.reviewed = true; save(true); };
  d.querySelector("[data-close]").onclick = () => { state.selected = null; renderTerms(); };
}
// Called from the deck: open a word in the Words drawer.
window.openWord = (id) => { state.selected = id; state.filter = "all"; $("#term-filter").value = ""; renderTerms(); showPage("#all"); };

function renderFaqs() {
  const list = $("#faq-list");
  if (!state.faqs.length) return (list.innerHTML = `<p class="dim" style="padding-top:16px">No questions yet.</p>`);
  const pending = state.faqs.filter((f) => !f.reviewed).length;
  const bulk = pending ? `<div class="row" style="padding:14px 0"><span class="dim">${pending} ${pending === 1 ? "question is" : "questions are"} not reviewed yet and will not publish.</span> <button class="btn quiet" id="faq-keep-all">Keep all ${pending}</button></div>` : "";
  list.innerHTML = bulk + state.faqs.map((f, i) => `
    <div class="rowitem ${isKept(f) ? "" : "off"}">
      <div class="q">${esc(f.question)}</div>
      <div class="meta">${f.topic ? `<span>${esc(f.topic)}</span>` : ""}<span data-i="${i}">${includeToggle(isKept(f))}</span></div>
      <p>${esc(f.answer)}</p>
      ${f.sourceUrls?.length ? `<span class="src">from ${f.sourceUrls.map(esc).join(", ")}</span>` : ""}
    </div>`).join("");
  list.querySelectorAll("[data-i] .toggle").forEach((b) => (b.onclick = () => { const f = state.faqs[b.parentElement.dataset.i]; f.approved = !isKept(f); f.reviewed = true; api.put("faqs", state.faqs); renderFaqs(); updateStatus(); }));
  const all = $("#faq-keep-all");
  if (all) all.onclick = () => { state.faqs.forEach((f) => { if (!f.reviewed) { f.approved = true; f.reviewed = true; } }); api.put("faqs", state.faqs); renderFaqs(); updateStatus(); };
}

function renderPersonalize() {
  const p = state.config?.personalization ?? { enabled: false, abTest: false };
  const en = $("#pers-enabled"), ab = $("#pers-ab"), note = $("#pers-note");
  en.checked = !!p.enabled; ab.checked = !!p.abTest; ab.disabled = !p.enabled;
  const describe = () => {
    note.textContent = !en.checked ? "Off. Every visitor gets the plain definition."
      : ab.checked ? "A/B mode. Each visitor gets one random approved framing. Compare in Insights after a week or two."
      : "On. Profiles decide how much personalization each visitor gets (see advanced).";
    $("#pers-state").textContent = !en.checked ? "off" : ab.checked ? "A/B" : "on";
  };
  describe();
  const save = () => {
    if (!state.config) return;
    state.config.personalization = { enabled: en.checked, abTest: en.checked && ab.checked };
    ab.disabled = !en.checked;
    if (!en.checked) ab.checked = false;
    describe();
    api.put("config", state.config).then(() => (note.textContent += " Saved. Publish to apply."));
  };
  en.onchange = save; ab.onchange = save;
}

async function renderStats() {
  const el = $("#stats-body");
  el.innerHTML = `<p class="mono dim">Loading…</p>`;
  let s;
  try { s = await fetch("/api/stats?days=30").then((r) => r.json()); } catch { s = { error: "fetch failed" }; }
  if (s.error) {
    const tokenMissing = /CLOUDFLARE_API_TOKEN/.test(s.error);
    el.innerHTML = `<div class="notice">
      <strong>${tokenMissing ? "No API token in this terminal." : "Couldn't read analytics."}</strong><br>
      ${tokenMissing
        ? "Stats read from your Cloudflare account. Export <code>CLOUDFLARE_API_TOKEN</code> (with Account Analytics: Read) and restart <code>tooltips-help review</code>."
        : `Nothing has been deployed yet, or the token lacks Account Analytics: Read. Detail: <code>${esc(s.error)}</code>`}
    </div>`;
    return;
  }
  const name = (id) => state.terms.find((t) => t.id === id)?.term ?? id;
  const pct = (a, b) => (b ? Math.round((a / b) * 100) + "%" : "–");
  const dwell = (ms) => (ms ? Math.round(ms / 100) / 10 + "s" : "–");
  if (!s.byTerm.length) return (el.innerHTML = `<div class="notice ok">Connected, but no hovers recorded in the last ${s.days} days. Once the script is on your site, numbers appear here within a few minutes.</div>`);
  const table = (head, rows) => `<div class="scroll"><table><thead><tr>${head.map((h, i) => `<th class="${i ? "num" : ""}">${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td class="${i === 0 ? "w" : "num"}">${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  el.innerHTML = `<div class="two" style="margin-top:0">
    <section><div class="sec-head"><h2>Most opened</h2></div>${table(["Word", "Opens", "To glossary", "Dwell"], s.byTerm.slice(0, 20).map((r) => [esc(name(r.term)), Math.round(r.shows), pct(r.clicks, r.shows), dwell(r.avg_dwell_ms)]))}</section>
    <section><div class="sec-head"><h2>Unanswered searches</h2><span class="mono dim">your next questions</span></div>${s.misses?.length ? table(["Typed into the help center", "Times"], s.misses.slice(0, 20).map((r) => [`“${esc(r.query)}”`, Math.round(r.count)])) : `<p class="dim">None in this period.</p>`}</section>
  </div>
  <div class="two">
    <section><div class="sec-head"><h2>Framings</h2></div>${s.byFraming.length ? table(["Word", "Framing", "Opens", "Click"], s.byFraming.slice(0, 40).map((r) => [esc(name(r.term)), esc(r.framing), Math.round(r.shows), pct(r.clicks, r.shows)])) : `<p class="dim">Turn on A/B or personalization to compare framings.</p>`}</section>
    <section><div class="sec-head"><h2>Pages</h2></div>${table(["Path", "Opens"], s.byPage.slice(0, 15).map((r) => [esc(r.path), Math.round(r.shows)]))}</section>
  </div>`;
}

function renderProfiles() {
  const profiles = state.config?.profiles ?? [];
  $("#profile-list").innerHTML = profiles.map((p) => `
    <div class="rowitem">
      <div class="q">${esc(p.label)}</div>
      <div class="meta"><span>level ${p.personalizationLevel}</span>${p.preferredFraming ? `<span>${esc(p.preferredFraming)}</span>` : ""}</div>
      <p class="src">${esc(JSON.stringify(p.rules))}</p>
    </div>`).join("") || `<p class="dim">No profiles in config. Edit tooltips-help.config.json.</p>`;
}

function renderPrompts() {
  $("#prompt-list").innerHTML = `<div class="rows">${["digest", "faqs", "terms", "variants", "brand"].map((n) => `<div class="rowitem"><div class="q">${n}.md</div><span class="src">packages/core/src/prompts/${n}.md</span></div>`).join("")}</div>`;
}

function esc(s) { return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]); }
load();
