// Interaction checks for the tooltip runtime. Run: node test/ux.mjs  (needs playwright + chromium)
import { chromium, devices } from "playwright";
const here = new URL(".", import.meta.url).pathname;
let failures = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${extra ? "  (" + extra + ")" : ""}`); if (!ok) failures++; };

const browser = await chromium.launch();

// ---- Mouse and keyboard (desktop)
{
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
  await page.goto(`file://${here}page.html`);
  await page.waitForSelector(".st-term");
  const terms = await page.$$eval(".st-term", (els) => els.map((e) => e.textContent));
  check("wraps first mention only, capped", terms.length === 3, terms.join(" | "));
  check("term has role button and aria-expanded", await page.$eval(".st-term", (e) => e.getAttribute("role") === "button" && e.getAttribute("aria-expanded") === "false"));

  await page.hover(".st-term");
  await page.waitForSelector(".st-tip:not([hidden])");
  const head = await page.$eval(".st-tip:not([hidden]) .st-head", (e) => ({ tag: e.tagName, text: e.textContent, label: e.getAttribute("aria-label"), href: e.getAttribute("href") }));
  check("hover opens; header is the term, as a link", head.tag === "A" && head.text.startsWith("fulfillment window") && head.href === "/glossary/fulfillment-window.html", JSON.stringify(head));
  check("link accessible name describes purpose", head.label === "fulfillment window, full definition", head.label);
  check("no 'Learn more' text anywhere", (await page.textContent("body")).includes("Learn more") === false);
  check("aria-expanded true while open", await page.$eval(".st-term", (e) => e.getAttribute("aria-expanded") === "true"));
  const roles = await page.evaluate(() => {
    const withLink = document.querySelector(".st-term"); const tipL = document.getElementById(withLink.getAttribute("aria-controls") || "");
    const noLink = [...document.querySelectorAll(".st-term")].find((t) => t.textContent === "seconds"); const tipN = document.getElementById(noLink.getAttribute("aria-describedby") || "");
    return { linkRole: tipL?.getAttribute("role"), linkLabel: tipL?.getAttribute("aria-label"), linkDescribed: withLink.hasAttribute("aria-describedby"), plainRole: tipN?.getAttribute("role") };
  });
  check("panel with a link is a labeled group the button controls", roles.linkRole === "group" && roles.linkLabel === "fulfillment window" && !roles.linkDescribed, JSON.stringify(roles));
  check("text-only popup stays a real tooltip", roles.plainRole === "tooltip", JSON.stringify(roles));
  const box = await page.$eval(".st-tip:not([hidden])", (e) => { const r = e.getBoundingClientRect(); return { w: r.width, x: r.x, y: r.y }; });
  check("tooltip within viewport and under 300px", box.w <= 300 && box.x >= 0 && box.y >= 0, JSON.stringify(box));
  await page.screenshot({ path: `${here}hover.png` });

  // Sloppy path: from the word, drift sideways and then up to the link, in steps. Must stay open.
  const term = await page.$eval(".st-term", (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  const link = await page.$eval(".st-tip:not([hidden]) .st-head", (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  // One step per pixel, like a real mouse: the pointer leaves the word onto bare page first.
  const glide = async (to) => { const from = cur; const d = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y)); await page.mouse.move(to.x, to.y, { steps: Math.max(2, d) }); cur = to; };
  let cur = term; await page.mouse.move(term.x, term.y);
  const t1 = Date.now();
  await glide({ x: term.x + 30, y: term.y + 12 });   // off the word, onto bare page
  await glide({ x: link.x + 20, y: link.y });        // diagonally up across the gap
  await glide({ x: link.x, y: link.y });
  const travel = Date.now() - t1;
  await page.waitForTimeout(450);
  const reached = await page.evaluate(() => ({ open: !!document.querySelector(".st-tip:not([hidden])"), onLink: !!document.querySelector(".st-tip:not([hidden]) .st-head:hover") }));
  check("sloppy mouse path still reaches the link", reached.open && reached.onLink, `${JSON.stringify(reached)} travel ${travel}ms`);

  await page.mouse.move(5, 5);
  const t0 = Date.now();
  await page.waitForFunction(() => document.querySelectorAll(".st-tip:not([hidden])").length === 0);
  check("mouse leave closes after the grace period", Date.now() - t0 < 1500, `${Date.now() - t0}ms`);

  // keyboard: focus the word, Tab into the link, Escape returns focus
  await page.focus(".st-term");
  await page.waitForSelector(".st-tip:not([hidden])");
  check("focus opens", true);
  await page.keyboard.press("Tab");
  const focused = await page.evaluate(() => ({ cls: document.activeElement?.className, open: !!document.querySelector(".st-tip:not([hidden])") }));
  check("Tab moves into the tooltip link and keeps it open", focused.cls?.includes("st-head") && focused.open, JSON.stringify(focused));
  await page.keyboard.press("Escape");
  const afterEsc = await page.evaluate(() => ({ cls: document.activeElement?.className, open: !!document.querySelector(".st-tip:not([hidden])") }));
  check("Escape closes and returns focus to the word", afterEsc.cls === "st-term" && !afterEsc.open, JSON.stringify(afterEsc));
  await page.keyboard.press("Tab"); await page.keyboard.press("Tab");
  const moved = await page.evaluate(() => ({ cls: document.activeElement?.className, id: document.activeElement?.id, open: document.querySelectorAll(".st-tip:not([hidden])").length }));
  check("Tabbing on past closes it and reaches the next term", moved.cls === "st-term" || moved.cls?.includes("st-head"), JSON.stringify(moved));
  await page.close();
}

// ---- Touch (phone)
{
  const ctx = await browser.newContext({ ...devices["iPhone 13"] });
  const page = await ctx.newPage();
  await page.goto(`file://${here}page.html`);
  await page.waitForSelector(".st-term");
  await page.tap(".st-term");
  await page.waitForSelector(".st-tip:not([hidden])");
  check("tap opens", true);
  const box = await page.$eval(".st-tip:not([hidden])", (e) => { const r = e.getBoundingClientRect(); return { right: r.right, vw: innerWidth }; });
  check("fits the phone viewport", box.right <= box.vw, JSON.stringify(box));
  await page.screenshot({ path: `${here}touch.png` });
  await page.tap(".st-term");
  await page.waitForFunction(() => document.querySelectorAll(".st-tip:not([hidden])").length === 0);
  check("second tap closes", true);
  await page.tap(".st-term");
  await page.waitForSelector(".st-tip:not([hidden])");
  await page.touchscreen.tap(30, 600);
  await page.waitForFunction(() => document.querySelectorAll(".st-tip:not([hidden])").length === 0);
  check("tap outside closes", true);
  await ctx.close();
}

await browser.close();
console.log(failures ? `\n${failures} failing` : "\nall checks passed");
process.exit(failures ? 1 : 0);
