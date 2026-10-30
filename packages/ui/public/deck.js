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
        ${showMore ? `
        <div class="more">
          <h4>Where it shows</h4>
          <ul>${(t.pages || []).slice(0, 5).map((p) => `<li><span>${esc(p.title || p.url)}</span><span>${p.count}×</span></li>`).join("")}
          ${t.pages && t.pages.length > 5 ? `<li><span class="muted">plus ${t.pages.length - 5} more</span></li>` : ""}</ul>
          <h4>Already explained?</h4>
          <p>${defined}</p>
          <h4>Definition page</h4>
          <label><input type="checkbox" data-gp ${t.glossaryPage ? "checked" : ""}> Give this word its own glossary page${state.config?.glossaryPages?.basePath ? ` at <code>${state.config.glossaryPages.basePath}/${slug(t.term)}.html</code>` : ""}</label>
          ${faqs.length ? `<h4>Related questions</h4><ul>${faqs.map((f) => `<li><span>${esc(f.question)}</span></li>`).join("")}</ul>` : ""}
          <h4>Also matches</h4>
          <p class="muted">${(t.aliases || []).map(esc).join(", ") || "no aliases"}</p>
        </div>` : ""}
      </div>`;

    // Wide screens: details live in the side panel, always open.
    const side = document.getElementById("card-side");
    if (side) {
      side.innerHTML = `
        <h4 style="margin:0 0 4px;font-size:12px;color:var(--muted)">Where it shows</h4>
        <ul style="list-style:none;padding:0;margin:0 0 12px">${(t.pages || []).slice(0, 6).map((p) => `<li style="display:flex;justify-content:space-between;gap:12px;padding:2px 0"><span style="overflow-wrap:anywhere">${esc(p.title || p.url)}</span><span style="color:var(--muted)">${p.count}×</span></li>`).join("")}${t.pages && t.pages.length > 6 ? `<li class="muted">plus ${t.pages.length - 6} more</li>` : ""}</ul>
        <h4 style="margin:0 0 4px;font-size:12px;color:var(--muted)">Already explained?</h4>
        <p style="margin:0 0 12px">${defined}</p>
        <h4 style="margin:0 0 4px;font-size:12px;color:var(--muted)">Definition page</h4>
        <label style="display:flex;gap:8px;align-items:flex-start;margin:0 0 12px"><input type="checkbox" data-gp-side ${t.glossaryPage ? "checked" : ""}> <span>Give this word its own page${state.config?.glossaryPages?.basePath ? ` at <code>${state.config.glossaryPages.basePath}/${slug(t.term)}.html</code>` : ""}</span></label>
        ${faqs.length ? `<h4 style="margin:0 0 4px;font-size:12px;color:var(--muted)">Related questions</h4><ul style="list-style:none;padding:0;margin:0 0 12px">${faqs.map((f) => `<li>${esc(f.question)}</li>`).join("")}</ul>` : ""}
        <h4 style="margin:0 0 4px;font-size:12px;color:var(--muted)">Also matches</h4>
        <p class="muted" style="margin:0">${(t.aliases || []).map(esc).join(", ") || "no aliases"}</p>`;
      const gps = side.querySelector("[data-gp-side]");
      if (gps) gps.onchange = () => { t.glossaryPage = gps.checked; persist(); };
    }
    const card = stage.firstElementChild;
    requestAnimationFrame(() => card.classList.remove("out-left", "out-right"));
    card.querySelector("[data-def]").addEventListener("blur", (e) => {
      const v = e.target.textContent.trim();
      if (v && v !== t.definition) { t.definition = v; t.variantsStale = true; persist(); }
    });
    card.querySelectorAll("[data-act]").forEach((b) => (b.onclick = () => act(b.dataset.act)));
    const gp = card.querySelector("[data-gp]");
    if (gp) gp.onchange = () => { t.glossaryPage = gp.checked; persist(); };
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
