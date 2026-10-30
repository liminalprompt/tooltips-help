// Review UI. Reads and writes .tooltips-help/*.json through the CLI's local API.
const api = {
  get: (k) => fetch(`/api/state/${k}`).then((r) => r.json()),
  put: (k, v) => fetch(k === "config" ? "/api/config" : `/api/state/${k}`, { method: "PUT", body: JSON.stringify(v) }),
  config: () => fetch("/api/config").then((r) => r.json()),
};
const $ = (s) => document.querySelector(s);
const status = (m) => ($("#status").textContent = m);
const MAX = 160;

let state = { terms: [], faqs: [], size: null, config: null };

async function load() {
  [state.terms, state.faqs, state.size, state.config, state.status] = await Promise.all([
    api.get("terms"), api.get("faqs"), api.get("size-suggestion"), api.config(),
    fetch("/api/status").then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  state.terms ??= []; state.faqs ??= [];
  if (state.status?.mode === "worker") {
    $("#nav-setup").hidden = false;
    renderSetup();
    if (!state.terms.length) showPage("#setup");
    if (state.status.auth === "cookie") {
      const lo = $("#btn-logout"); lo.hidden = false;
      lo.onclick = async () => { await fetch("/api/auth/logout", { method: "POST" }); location.replace("/admin/"); };
    }
  }
  renderSize(); renderTerms(); renderFaqs(); renderProfiles(); renderPrompts(); renderPersonalize(); renderMentionsDefault();
  if (window.renderDeck) window.renderDeck();
  updateStatus();
}

function updateStatus() {
  const kept = state.terms.filter((t) => t.approved).length;
  const faqs = state.faqs.filter((f) => f.approved).length;
  status(`${kept} of ${state.terms.length} words kept · ${faqs} questions`);
}

// Topic colors: a stable hue per topic so grouping reads at a glance.
const topicClass = (() => {
  const seen = new Map();
  return (topic) => {
    if (!topic) return "neutral";
    if (!seen.has(topic)) seen.set(topic, `t${seen.size % 8}`);
    return seen.get(topic);
  };
})();

// Nav
function showPage(hash) {
  document.querySelectorAll("nav a").forEach((x) => x.classList.toggle("on", x.getAttribute("href") === hash));
  document.querySelectorAll(".page").forEach((p) => (p.hidden = "#" + p.id !== hash));
  if (hash === "#stats") renderStats();
  window.scrollTo(0, 0);
}
document.querySelectorAll("nav a").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); showPage(a.getAttribute("href")); }));

// Setup (hosted admin only)
let pollTimer;
async function renderSetup() {
  const st = state.status;
  const site = $("#step-site"), crawl = $("#step-crawl"), pub = $("#step-publish");
  const set = (el, cls, stateText, note) => { el.classList.toggle("done", cls === "done"); el.querySelector("[data-state]").textContent = stateText || ""; if (note != null) el.querySelector("[data-note]").textContent = note; };

  $("#site-url").value = st.site?.url ?? "";
  set(site, st.site ? "done" : "", st.site ? "Saved" : "", st.site ? `We'll read up to ${st.site.maxPages} pages.` : "");
  $("#site-form").onsubmit = async (e) => {
    e.preventDefault();
    const r = await fetch("/api/site", { method: "POST", body: JSON.stringify({ url: $("#site-url").value }) }).then((r) => r.json());
    if (r.error) return set(site, "", "", r.error);
    await refreshStatus(); renderSetup();
  };

  const j = st.jobs || {};
  const crawlJob = j.crawl, genJob = j.generate, pubJob = j.publish;
  const busy = crawlJob?.status === "running" || genJob?.status === "running";
  const bar = crawl.querySelector(".progress");
  const active = genJob?.status === "running" ? genJob : crawlJob?.status === "running" ? crawlJob : null;
  bar.hidden = !active;
  if (active && active.total) bar.querySelector("[data-bar]").style.width = `${Math.round(((active.done ?? 0) / active.total) * 100)}%`;
  const crawlState = st.counts.terms ? "done" : "";
  set(crawl, crawlState,
    st.counts.terms ? `${st.counts.terms} words, ${st.counts.faqs} questions` : st.counts.pages ? `${st.counts.pages} pages read` : "",
    active ? active.message : genJob?.status === "error" ? `Generation failed: ${genJob.message}` : crawlJob?.status === "error" ? `Crawl failed: ${crawlJob.message}` : crawlJob?.status === "done" && !st.counts.terms ? `${crawlJob.message}. Now generate the cards.` : genJob?.status === "done" ? `${genJob.message}. Go to Review.` : "");
  $("#btn-crawl").disabled = !st.site || busy;
  $("#btn-generate").disabled = !st.counts.pages || busy;
  $("#btn-crawl").textContent = st.counts.pages ? "Crawl again" : "Crawl site";
  $("#btn-crawl").onclick = async () => { const r = await fetch("/api/crawl", { method: "POST" }).then((r) => r.json()); if (r.error) set(crawl, "", "", r.error); else startPolling(); };
  $("#btn-generate").onclick = async () => { const r = await fetch("/api/generate", { method: "POST", body: JSON.stringify({ quality: $("#opt-quality").checked }) }).then((r) => r.json()); if (r.error) set(crawl, "", "", r.error); else startPolling(); };

  const kept = state.terms.filter((t) => t.approved).length;
  set(pub, st.counts.published ? "done" : "", st.counts.published ? "Live" : "", pubJob?.status === "error" ? pubJob.message : pubJob?.status === "done" ? pubJob.message : kept ? `${kept} words ready to publish.` : "");
  $("#btn-publish").disabled = !kept;
  $("#btn-publish").onclick = async () => {
    set(pub, "", "Publishing…", "");
    const r = await fetch("/api/publish", { method: "POST" }).then((r) => r.json());
    await refreshStatus(); renderSetup();
    if (r.error) set(pub, "", "", r.error);
  };
  $("#snippet-box").hidden = !st.counts.published;

  // Step 4: machine-readable publishing
  const ag = st.agents;
  const agStep = $("#step-agents");
  agStep.hidden = !ag;
  if (ag) {
    set(agStep, st.counts.published ? "done" : "", st.counts.published ? "Published" : "After publish", "");
    $("#agent-links").innerHTML = st.counts.published
      ? `<a href="${ag.llms}" target="_blank">llms.txt</a> · <a href="${ag.llmsFull}" target="_blank">llms-full.txt</a> · <a href="${ag.feed}" target="_blank">glossary.json</a> · Markdown versions of every help and glossary page`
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
      if (r.ok) set(agStep, "done", "Live on your domain", "");
    };
  }
  $("#snippet").textContent = st.snippet;
  $("#links").innerHTML = [st.helpUrl && `<a href="${st.helpUrl}" target="_blank">Help center</a>`, st.glossaryUrl && `<a href="${st.glossaryUrl}" target="_blank">Glossary</a>`].filter(Boolean).join(" · ");
  if (busy) startPolling(); else clearInterval(pollTimer);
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

function renderSize() {
  const s = state.size;
  const table = $("#size-table");
  if (!s) {
    table.innerHTML = "<tr><td>No crawl yet. Run <code>tooltips-help crawl</code>, then <code>tooltips-help generate</code>.</td></tr>";
    $("#size-apply").disabled = true;
    return;
  }
  const slider = $("#size-slider"), out = $("#size-out"), note = $("#size-note");
  const kept = state.terms.filter((t) => t.approved).length;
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
      ["Coverage at this target", cov + "% of pages get a tooltip"],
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

function renderTerms() {
  const q = ($("#term-filter").value || "").toLowerCase();
  const list = $("#term-list");
  list.innerHTML = "";
  const shown = state.terms.filter((t) => t.term.toLowerCase().includes(q));
  if (!shown.length) {
    list.innerHTML = `<p class="muted" style="margin-top:16px">${state.terms.length ? "No words match that filter." : "No words yet. Run <code>tooltips-help generate</code>."}</p>`;
    return;
  }
  for (const t of shown) {
    const card = document.createElement("div");
    card.className = "card" + (t.approved ? "" : " off");
    card.innerHTML = `
      <div class="row">
        <span class="score">${t.score.toFixed(2)}</span>
        <strong class="grow">${esc(t.term)}</strong>
        <span class="tag neutral">${t.stats.pagesSeen} page${t.stats.pagesSeen === 1 ? "" : "s"}</span>
        ${includeToggle(t.approved)}
      </div>
      <textarea data-def aria-label="Definition for ${esc(t.term)}">${esc(t.definition)}</textarea>
      <div class="variants">${t.variants.map((v, i) => `
        <div class="variant">
          <span class="f">${v.framing}</span>
          <div><textarea data-v="${i}" aria-label="${v.framing} framing">${esc(v.text)}</textarea><span class="chars ${v.text.length > MAX ? "over" : ""}">${v.text.length}/${MAX}${v.text.length > MAX ? " · too long, will be cut" : ""}</span></div>
          ${includeToggle(v.approved).replace('class="toggle', `data-vt="${i}" class="toggle`)}
        </div>`).join("")}
      </div>`;
    card.querySelector(".row .toggle").onclick = () => { t.approved = !t.approved; save(); };
    card.querySelector("[data-def]").onchange = (e) => { t.definition = e.target.value; t.variantsStale = true; save(); };
    card.querySelectorAll("[data-v]").forEach((ta) => (ta.onchange = (e) => { t.variants[ta.dataset.v].text = e.target.value; save(); }));
    card.querySelectorAll("[data-vt]").forEach((b) => (b.onclick = () => { const v = t.variants[b.dataset.vt]; v.approved = !v.approved; save(); }));
    list.append(card);
  }
  function save() { api.put("terms", state.terms); renderTerms(); updateStatus(); }
}
$("#term-filter").oninput = renderTerms;

function renderFaqs() {
  const list = $("#faq-list");
  if (!state.faqs.length) return (list.innerHTML = `<p class="muted">No questions yet. Run <code>tooltips-help generate</code>.</p>`);
  list.innerHTML = state.faqs.map((f, i) => `
    <div class="rowitem ${f.approved ? "" : "off"}">
      <div class="q">${esc(f.question)}</div>
      <div class="meta">${f.topic ? `<span class="tag ${topicClass(f.topic)}">${esc(f.topic)}</span>` : ""}<span data-i="${i}">${includeToggle(f.approved)}</span></div>
      <p>${esc(f.answer)}</p>
      ${f.sourceUrls?.length ? `<span class="src">From ${f.sourceUrls.map(esc).join(", ")}</span>` : ""}
    </div>`).join("");
  list.querySelectorAll("[data-i] .toggle").forEach((b) => (b.onclick = () => { const f = state.faqs[b.parentElement.dataset.i]; f.approved = !f.approved; api.put("faqs", state.faqs); renderFaqs(); updateStatus(); }));
}

function renderPersonalize() {
  const p = state.config?.personalization ?? { enabled: false, abTest: false };
  const en = $("#pers-enabled"), ab = $("#pers-ab"), note = $("#pers-note");
  en.checked = !!p.enabled; ab.checked = !!p.abTest; ab.disabled = !p.enabled;
  const describe = () => {
    note.textContent = !en.checked ? "Off. Every visitor gets the plain definition."
      : ab.checked ? "A/B mode. Each visitor gets one random approved framing. Compare in Stats after a week or two."
      : "On. Profiles decide how much personalization each visitor gets (see advanced).";
  };
  describe();
  const save = () => {
    if (!state.config) return;
    state.config.personalization = { enabled: en.checked, abTest: en.checked && ab.checked };
    ab.disabled = !en.checked;
    if (!en.checked) ab.checked = false;
    describe();
    api.put("config", state.config).then(() => (note.textContent += " Saved. Run build and deploy to apply."));
  };
  en.onchange = save; ab.onchange = save;
}

async function renderStats() {
  const el = $("#stats-body");
  el.innerHTML = `<p class="muted">Loading…</p>`;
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
  el.innerHTML = `<div class="stats">
    <h3>Most hovered words</h3>
    <table><tr><th>Word</th><th>Shows</th><th>Click to glossary</th><th>Avg dwell</th></tr>
    ${s.byTerm.slice(0, 20).map((r) => `<tr><td>${esc(name(r.term))}</td><td>${Math.round(r.shows)}</td><td>${pct(r.clicks, r.shows)}</td><td>${dwell(r.avg_dwell_ms)}</td></tr>`).join("")}
    </table>
    ${s.byFraming.length ? `<h3>Framing comparison</h3><table><tr><th>Word</th><th>Framing</th><th>Shows</th><th>Click</th></tr>
    ${s.byFraming.slice(0, 40).map((r) => `<tr><td>${esc(name(r.term))}</td><td>${esc(r.framing)}</td><td>${Math.round(r.shows)}</td><td>${pct(r.clicks, r.shows)}</td></tr>`).join("")}</table>` : `<p class="muted" style="margin-top:24px">Turn on A/B or personalization to compare framings.</p>`}
    ${s.misses?.length ? `<h3>Searches with no answer</h3><p class="muted">Your next questions to add.</p><table>${s.misses.slice(0, 20).map((r) => `<tr><td>${esc(r.query)}</td><td>${Math.round(r.count)}</td></tr>`).join("")}</table>` : ""}
    <h3>Pages</h3>
    <table>${s.byPage.slice(0, 15).map((r) => `<tr><td>${esc(r.path)}</td><td>${Math.round(r.shows)}</td></tr>`).join("")}</table>
  </div>`;
}

function renderProfiles() {
  const profiles = state.config?.profiles ?? [];
  $("#profile-list").innerHTML = profiles.map((p) => `
    <div class="rowitem">
      <div class="q">${esc(p.label)}</div>
      <div class="meta"><span class="tag neutral">level ${p.personalizationLevel}</span>${p.preferredFraming ? `<span class="tag">${p.preferredFraming}</span>` : ""}</div>
      <p class="src">${esc(JSON.stringify(p.rules))}</p>
    </div>`).join("") || `<p class="muted">No profiles in config. Edit tooltips-help.config.json.</p>`;
}

function renderPrompts() {
  $("#prompt-list").innerHTML = `<div class="rows">${["digest", "faqs", "terms", "variants", "brand"].map((n) => `<div class="rowitem"><div class="q">${n}.md</div><span class="src">packages/core/src/prompts/${n}.md</span></div>`).join("")}</div>`;
}

function esc(s) { return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]); }
load();
