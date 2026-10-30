// Swipe deck: one card per term. Keep / Skip / Edit. Depends on app.js having loaded `state`.
(function () {
  const stage = document.getElementById("card-stage");
  const STOP_AFTER = 40;
  let order = [];       // term indexes in review order (strongest first)
  let pos = 0;
  let history = [];     // for undo
  let showMore = false;

  window.renderDeck = function () {
    order = state.terms.map((t, i) => i).sort((a, b) => state.terms[b].score - state.terms[a].score);
    // Resume where they left off: first term not yet reviewed.
    pos = order.findIndex((i) => state.terms[i].reviewed !== true);
    if (pos < 0) pos = order.length;
    draw();
  };


  // Details block shared by the side panel (wide screens) and the in-card panel (narrow screens).
  function detailsHtml(t, faqs, defined) {
    const siteDefault = state.config?.generation?.mentions || "first";
    const mode = t.mentions || "default";
    const pages = (t.pages || []).slice(0, 6);
    const excluded = (p) => (t.excludePaths || []).includes(pathOf(p.url));
    return `
      <h4>Where it shows</h4>
      <ul>${pages.map((p, i) => `<li><label style="display:flex;gap:8px;align-items:center;flex:1;min-width:0;cursor:pointer"><input type="checkbox" data-page="${i}" ${excluded(p) ? "" : "checked"} aria-label="Show on ${esc(p.title || p.url)}"><span style="overflow-wrap:anywhere;${excluded(p) ? "text-decoration:line-through;opacity:.6" : ""}">${esc(p.title || p.url)}</span></label><span>${p.count}×</span></li>`).join("")}
      ${t.pages && t.pages.length > 6 ? `<li><span class="muted">plus ${t.pages.length - 6} more</span></li>` : ""}</ul>
      <p class="muted" style="margin:4px 0 0">Untick a page to keep this word off it.</p>
      <h4>Which mentions</h4>
      <label style="display:flex;gap:8px;align-items:center"><span>On a page, show the tooltip on</span>
        <select data-mentions aria-label="Which mentions get a tooltip">
          <option value="default" ${mode === "default" ? "selected" : ""}>site default (${siteDefault === "all" ? "every mention" : "first mention"})</option>
          <option value="first" ${mode === "first" ? "selected" : ""}>first mention only</option>
          <option value="all" ${mode === "all" ? "selected" : ""}>every mention</option>
        </select></label>
      <h4>Already explained?</h4>
      <p>${defined}</p>
      <h4>Definition page</h4>
      <label><input type="checkbox" data-gp ${t.glossaryPage ? "checked" : ""}> Give this word its own glossary page${state.config?.glossaryPages?.basePath ? ` at <code>${state.config.glossaryPages.basePath}/${slug(t.term)}.html</code>` : ""}</label>
      ${faqs.length ? `<h4>Related questions</h4><ul>${faqs.map((f) => `<li><span>${esc(f.question)}</span></li>`).join("")}</ul>` : ""}
      <h4>Also matches</h4>
      <p class="muted">${(t.aliases || []).map(esc).join(", ") || "no aliases"}</p>`;
  }
  function wireDetails(root, t) {
    root.querySelectorAll("[data-page]").forEach((cb) => (cb.onchange = () => {
      const p = pathOf(t.pages[cb.dataset.page].url);
      const set = new Set(t.excludePaths || []);
      cb.checked ? set.delete(p) : set.add(p);
      t.excludePaths = [...set];
      persist(); draw();
    }));
    const sel = root.querySelector("[data-mentions]");
    if (sel) sel.onchange = () => { if (sel.value === "default") delete t.mentions; else t.mentions = sel.value; persist(); };
    const gp = root.querySelector("[data-gp]");
    if (gp) gp.onchange = () => { t.glossaryPage = gp.checked; persist(); };
  }
  function pathOf(url) { try { return new URL(url).pathname; } catch { return url; } }

  function confidence(t) {
    const solid = t.stats.pagesSeen >= 3 && !t.stats.definedInPlace;
    if (t.score >= 2.5 && solid) return ["Strong pick", "keep"];
    if (t.score >= 1.2) return ["Good pick", "neutral"];
    return ["Weak pick", "warn"];
  }

  function draw(animClass) {
    const total = order.length;
    const pct = total ? Math.round((pos / total) * 100) : 0;
    document.getElementById("progress-bar").style.width = `${pct}%`;
    document.querySelector(".progress").setAttribute("aria-valuenow", pct);
    const kept = state.terms.filter((t) => t.reviewed && t.approved).length;
    document.getElementById("progress-text").textContent = total ? `${Math.min(pos, total)} of ${total} reviewed · ${kept} kept` : "";

    if (!total) {
      clearSide();
      stage.innerHTML = `<div class="tcard stopcard"><h2>No cards yet</h2><p class="muted">Run <code>tooltips-help crawl</code> then <code>tooltips-help generate</code>.</p></div>`;
      return;
    }
    if (pos >= total) return finish();
    if (pos === STOP_AFTER && !state.sawStop) return stopCard();

    const t = state.terms[order[pos]];
    const [confLabel, confClass] = confidence(t);
    const ex = t.example;
    const faqs = (t.relatedFaqIds || []).map((id) => state.faqs.find((f) => f.id === id)).filter(Boolean);
    const defined = t.stats.definedInPlace
      ? `Your site already explains this${t.pages[0] ? ` on <a href="${t.pages[0].url}" target="_blank">${esc(t.pages[0].title || t.pages[0].url)}</a>` : ""}.`
      : `Not explained anywhere on your site.`;

    stage.innerHTML = `
      <div class="tcard ${animClass || ""}">
        <p class="word">${esc(t.term)}</p>
        <div class="conf"><span class="tag ${confClass}">${confLabel}</span><span>on ${t.stats.pagesSeen} page${t.stats.pagesSeen === 1 ? "" : "s"}</span>${t.stats.definedInPlace ? `<span>· already explained on your site</span>` : ""}</div>
        <p class="def" contenteditable="true" spellcheck="true" data-def role="textbox" aria-label="Definition, click to edit">${esc(t.definition)}</p>
        ${ex ? `<div class="ex">${highlight(ex.sentence, t)}<span class="src">from ${esc(ex.title || ex.url)}</span></div>` : ""}
        <div class="actions">
          <button class="skip" data-act="skip">Skip<span class="kbd">←</span></button>
          <button data-act="more" aria-expanded="${showMore}">${showMore ? "Hide details" : "Details"}</button>
          <button class="keep" data-act="keep">Keep<span class="kbd">→</span></button>
        </div>
        <div class="under">
          <button data-act="undo" ${history.length ? "" : "disabled"}>Undo last</button>
          <span>Click the definition to edit it</span>
        </div>
        ${showMore ? `<div class="more">${detailsHtml(t, faqs, defined)}</div>` : ""}
      </div>`;

    // Wide screens: details live in the side panel, always open.
    const side = document.getElementById("card-side");
    if (side) { side.innerHTML = detailsHtml(t, faqs, defined); wireDetails(side, t); }
    const card = stage.firstElementChild;
    requestAnimationFrame(() => card.classList.remove("out-left", "out-right"));
    card.querySelector("[data-def]").addEventListener("blur", (e) => {
      const v = e.target.textContent.trim();
      if (v && v !== t.definition) { t.definition = v; t.variantsStale = true; persist(); }
    });
    card.querySelectorAll("[data-act]").forEach((b) => (b.onclick = () => act(b.dataset.act)));
    const more = card.querySelector(".more");
    if (more) wireDetails(more, t);
  }

  function act(a) {
    if (a === "more") { showMore = !showMore; return draw(); }
    if (a === "undo") {
      const last = history.pop();
      if (!last) return;
      const t = state.terms[last.i];
      t.approved = last.approved; t.reviewed = last.reviewed;
      pos = Math.max(0, pos - 1);
      persist(); return draw();
    }
    const i = order[pos];
    const t = state.terms[i];
    history.push({ i, approved: t.approved, reviewed: t.reviewed });
    t.approved = a === "keep";
    t.reviewed = true;
    persist();
    if (window.updateStatus) updateStatus();
    stage.firstElementChild.classList.add(a === "keep" ? "out-right" : "out-left");
    setTimeout(() => { pos++; draw(); }, 160);
  }

  function clearSide() { const side = document.getElementById("card-side"); if (side) side.innerHTML = ""; }
  function stopCard() {
    clearSide();
    const kept = state.terms.filter((t) => t.approved && t.reviewed).length;
    const left = order.length - pos;
    stage.innerHTML = `
      <div class="tcard stopcard">
        <h2>${kept} words kept. ${left} weaker picks left.</h2>
        <p class="muted">The remaining cards scored lower. You can finish now and skip them, or keep reviewing.</p>
        <div class="actions">
          <button data-act="finish-now">Finish, skip the rest</button>
          <button class="keep" data-act="continue">Review the rest</button>
        </div>
      </div>`;
    stage.querySelector("[data-act=continue]").onclick = () => { state.sawStop = true; draw(); };
    stage.querySelector("[data-act=finish-now]").onclick = () => {
      order.slice(pos).forEach((i) => { state.terms[i].approved = false; state.terms[i].reviewed = true; });
      pos = order.length; persist(); draw();
    };
  }

  function finish() {
    clearSide();
    const kept = state.terms.filter((t) => t.approved).length;
    const pages = state.terms.filter((t) => t.approved && t.glossaryPage).length;
    stage.innerHTML = `
      <div class="tcard stopcard">
        <h2>${kept} words ready to publish.</h2>
        <p class="muted">${pages} of them get a glossary page. Next, in your terminal:</p>
        <pre>tooltips-help build
tooltips-help deploy</pre>
        <div class="actions" style="grid-template-columns:1fr;max-width:240px"><button data-act="restart">Start review over</button></div>
      </div>`;
    stage.querySelector("[data-act=restart]").onclick = () => { state.terms.forEach((t) => (t.reviewed = false)); history = []; state.sawStop = false; persist(); window.renderDeck(); };
    if (window.updateStatus) updateStatus();
  }

  function persist() { api.put("terms", state.terms); }
  function highlight(sentence, t) {
    const names = [t.term, ...(t.aliases || [])].filter(Boolean).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return esc(sentence).replace(new RegExp(`\\b(${names.join("|")})\\b`, "i"), "<mark>$1</mark>");
  }
  function slug(s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, ""); }

  document.addEventListener("keydown", (e) => {
    if (document.getElementById("deck").hidden || e.target.isContentEditable) return;
    if (e.key === "ArrowRight") act("keep");
    if (e.key === "ArrowLeft") act("skip");
    if (e.key === "ArrowDown" || e.key === "ArrowUp") act("more");
    if (e.key === "z" && (e.metaKey || e.ctrlKey)) act("undo");
  });
})();
