// Review deck: one entry per word, set like a dictionary page. Keep / Skip / edit the definition.
// Depends on app.js having loaded `state`, `api`, `esc`, `updateStatus`, `openWord`.
(function () {
  const stage = document.getElementById("card-stage");
  const STOP_AFTER = 40;
  let order = [];       // term indexes in review order, strongest first
  let pos = 0;
  let history = [];     // for undo
  let showMore = false; // narrow screens: details inside the card

  window.renderDeck = function () {
    order = state.terms.map((t, i) => i).sort((a, b) => state.terms[b].score - state.terms[a].score);
    pos = order.findIndex((i) => state.terms[i].reviewed !== true);
    if (pos < 0) pos = order.length;
    draw();
  };

  const FRAMING_LABEL = { plain: "Plain", value: "Why", trust: "Reassure", tech: "Technical", resume: "Welcome back" };

  function detailsHtml(t, faqs, defined) {
    const siteDefault = state.config?.generation?.mentions || "first";
    const mode = t.mentions || "default";
    const pages = (t.pages || []).slice(0, 6);
    const excluded = (p) => (t.excludePaths || []).includes(pathOf(p.url));
    const variants = (t.variants || []).slice(0, 3);
    return `
      <section>
        <h3>Shows on</h3>
        <ul>${pages.map((p, i) => `<li><label class="check"><input type="checkbox" data-page="${i}" ${excluded(p) ? "" : "checked"} aria-label="Show on ${esc(p.title || p.url)}"><span style="overflow-wrap:anywhere;${excluded(p) ? "color:var(--faint);text-decoration:line-through" : ""}">${esc(p.title || p.url)}</span><span class="c">${p.count}×</span></label></li>`).join("")}</ul>
        ${t.pages && t.pages.length > 6 ? `<p class="mono dim" style="margin-top:6px">and ${t.pages.length - 6} more</p>` : ""}
        <p class="mono dim" style="margin-top:8px">${defined}</p>
      </section>
      ${variants.length ? `<section>
        <h3>Framings</h3>
        ${variants.map((v) => `<div class="frame ${v.approved ? "" : "off"}"><b>${FRAMING_LABEL[v.framing] || esc(v.framing)}</b><span>${esc(v.text)}</span></div>`).join("")}
        <button class="link" data-edit-all style="font-size:14px;margin-top:8px">Edit all ${t.variants.length}</button>
      </section>` : ""}
      <section>
        <h3>Options</h3>
        <label class="check"><input type="checkbox" data-gp ${t.glossaryPage ? "checked" : ""}>Own glossary page${state.config?.glossaryPages?.basePath ? `<span class="c">${esc(state.config.glossaryPages.basePath)}/${slug(t.term)}</span>` : ""}</label>
        <label class="check"><span>Mentions</span><select data-mentions aria-label="Which mentions get a tooltip" style="margin-left:auto">
          <option value="default" ${mode === "default" ? "selected" : ""}>site default (${siteDefault === "all" ? "every" : "first"})</option>
          <option value="first" ${mode === "first" ? "selected" : ""}>first only</option>
          <option value="all" ${mode === "all" ? "selected" : ""}>every mention</option>
        </select></label>
        <p class="mono dim" style="margin-top:6px">Also matches: ${(t.aliases || []).map(esc).join(", ") || "nothing else"}</p>
      </section>
      ${faqs.length ? `<section><h3>Related question${faqs.length === 1 ? "" : "s"}</h3>${faqs.map((f) => `<p class="serif" style="font-size:17px">${esc(f.question)} <span class="mono dim">${isKept(f) ? "included" : f.reviewed ? "excluded" : "not reviewed"}</span></p>`).join("")}</section>` : ""}`;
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
    const all = root.querySelector("[data-edit-all]");
    if (all) all.onclick = () => window.openWord?.(t.id);
  }
  function pathOf(url) { try { return new URL(url).pathname; } catch { return url; } }

  function confidence(t) {
    const solid = t.stats.pagesSeen >= 3 && !t.stats.definedInPlace;
    if (t.score >= 2.5 && solid) return "strong pick";
    if (t.score >= 1.2) return "good pick";
    return "weak pick";
  }

  function draw(animClass) {
    const total = order.length;
    const pct = total ? Math.round((pos / total) * 100) : 0;
    document.getElementById("progress-bar").style.width = `${pct}%`;
    document.querySelector("#deck .progress").setAttribute("aria-valuenow", pct);
    const kept = state.terms.filter((t) => t.reviewed && t.approved).length;
    document.getElementById("progress-text").textContent = total ? `${Math.min(pos, total)} / ${total} · ${kept} kept` : "";

    if (!total) {
      clearSide();
      stage.innerHTML = `<div class="tcard stopcard"><h2>No cards yet</h2><p>${state.status?.mode === "worker" ? `Crawl your site and generate the cards under <a href="#setup">Install</a>.` : `Run <code>tooltips-help crawl</code> then <code>tooltips-help generate</code>.`}</p></div>`;
      return;
    }
    if (pos >= total) return finish();
    if (pos === STOP_AFTER && !state.sawStop) return stopCard();

    const t = state.terms[order[pos]];
    const ex = t.example;
    const faqs = (t.relatedFaqIds || []).map((id) => state.faqs.find((f) => f.id === id)).filter(Boolean);
    const defined = t.stats.definedInPlace
      ? `Your site already explains this${t.pages[0] ? ` on <a href="${esc(t.pages[0].url)}" target="_blank" rel="noopener">${esc(t.pages[0].title || t.pages[0].url)}</a>` : ""}.`
      : `Not explained anywhere on your site.`;
    const upNext = order.slice(pos + 1, pos + 4).map((i) => `<b>${esc(state.terms[i].term)}</b>`).join(", ");
    const rest = Math.max(0, total - pos - 4);

    stage.innerHTML = `
      <div class="sheet ${pos < total - 1 ? "stacked" : ""}"><article class="tcard ${animClass || ""}" aria-label="Entry: ${esc(t.term)}">
        <p class="meta"><span class="strong">${confidence(t)}</span><span>${t.stats.pagesSeen} page${t.stats.pagesSeen === 1 ? "" : "s"}</span><span>${t.stats.definedInPlace ? "already explained on your site" : "not yet explained on your site"}</span><span class="n">${pos + 1} of ${total}</span></p>
        <h2 class="word"><span>${esc(t.term)}</span></h2>
        <label class="k" for="def-${esc(t.id)}">Definition</label>
        <textarea id="def-${esc(t.id)}" class="plain def" rows="2" data-def spellcheck="true">${esc(t.definition)}</textarea>
        <div class="under-def"><span>click to edit · framings are written from this</span><span data-count>${t.definition.length}</span></div>
        ${ex ? `<figure><blockquote>“${highlight(ex.sentence, t)}”</blockquote><figcaption>${esc(ex.title || ex.url)}</figcaption></figure>` : ""}
        <div class="decide">
          <button data-act="skip"><kbd>←</kbd>Skip</button>
          <button class="keep" data-act="keep">Keep<kbd>→</kbd></button>
        </div>
        <div class="foot">
          <button class="link" data-act="undo" ${history.length ? "" : "disabled"}>${history.length ? `undo · ${esc(state.terms[history[history.length - 1].i].term)} ${history[history.length - 1].wasKept ? "kept" : "skipped"}` : "undo"}</button>
          <button class="link" data-act="more" aria-expanded="${showMore}">${showMore ? "hide details" : "pages, framings, options"}</button>
          <span class="kbd-hint">E edits</span>
        </div>
        ${showMore ? `<div class="more">${detailsHtml(t, faqs, defined)}</div>` : ""}
      </article></div>
      <p class="next">next: ${upNext}${rest ? `, and ${rest} more, strongest first` : ""}</p>`;

    const side = document.getElementById("card-side");
    if (side) { side.innerHTML = detailsHtml(t, faqs, defined); wireDetails(side, t); }
    const card = stage.querySelector(".tcard");
    requestAnimationFrame(() => card.classList.remove("out-left", "out-right"));
    const def = card.querySelector("[data-def]");
    const grow = () => { def.style.height = "auto"; if (def.scrollHeight) def.style.height = def.scrollHeight + "px"; };
    window.growDef = grow;
    grow();
    def.addEventListener("input", () => { grow(); card.querySelector("[data-count]").textContent = def.value.length; });
    def.addEventListener("blur", () => {
      const v = def.value.trim();
      if (v && v !== t.definition) { t.definition = v; t.variantsStale = true; persist(); }
    });
    def.addEventListener("keydown", (e) => { if (e.key === "Escape") def.blur(); });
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
    history.push({ i, approved: t.approved, reviewed: t.reviewed, wasKept: a === "keep" });
    t.approved = a === "keep";
    t.reviewed = true;
    persist();
    if (window.updateStatus) updateStatus();
    stage.querySelector(".tcard")?.classList.add(a === "keep" ? "out-right" : "out-left");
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
        <p>The remaining cards scored lower. Finish now and skip them, or keep going.</p>
        <div class="decide">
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
    const kept = state.terms.filter(isKept).length;
    const pages = state.terms.filter((t) => isKept(t) && t.glossaryPage).length;
    const worker = state.status?.mode === "worker";
    stage.innerHTML = `
      <div class="tcard stopcard">
        <h2>${kept} words ready to publish.</h2>
        <p>${pages} of them get a glossary page.${worker ? "" : " Next, in your terminal:"}</p>
        ${worker ? "" : `<pre>tooltips-help build\ntooltips-help deploy</pre>`}
        <div class="decide" style="max-width:${worker ? 460 : 260}px">
          <button data-act="restart">Start review over</button>
          ${worker ? `<button class="keep" data-act="publish">Publish</button>` : ""}
        </div>
      </div>`;
    stage.querySelector("[data-act=restart]").onclick = () => { state.terms.forEach((t) => (t.reviewed = false)); history = []; state.sawStop = false; persist(); window.renderDeck(); };
    const pub = stage.querySelector("[data-act=publish]");
    if (pub) pub.onclick = () => window.publishNow?.();
    if (window.updateStatus) updateStatus();
  }

  function persist() { api.put("terms", state.terms); }
  function highlight(sentence, t) {
    const names = [t.term, ...(t.aliases || [])].filter(Boolean).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return esc(sentence).replace(new RegExp(`\\b(${names.join("|")})\\b`, "i"), "<mark>$1</mark>");
  }
  function slug(s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, ""); }

  document.addEventListener("keydown", (e) => {
    if (document.getElementById("deck").hidden) return;
    const typing = e.target.matches("textarea,input,select") || e.target.isContentEditable;
    if (typing) return;
    if (e.key === "ArrowRight") act("keep");
    if (e.key === "ArrowLeft") act("skip");
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { if (matchMedia("(max-width:1023px)").matches) act("more"); }
    if (e.key === "e" || e.key === "E") { const d = stage.querySelector("[data-def]"); if (d) { e.preventDefault(); d.focus(); d.setSelectionRange(d.value.length, d.value.length); } }
    if (e.key === "z" && (e.metaKey || e.ctrlKey)) act("undo");
  });
})();
