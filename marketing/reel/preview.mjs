import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
mkdirSync("preview", { recursive: true });
const browser = await chromium.launch({ channel: "chrome", chromiumSandbox: true });
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
page.on("pageerror", (e) => console.log("PAGE ERROR", e.message));
await page.goto(`file://${process.cwd()}/reel.html`);
for (const t of (process.argv[2] ?? "2,6.5,9.5,12.5,15,20.5,24.5,28.5,33.5,37.5,40,45.5,50,54").split(",").map(Number)) {
  await page.evaluate((tt) => window.seek(tt), t);
  await page.screenshot({ path: `preview/t${String(t).replace(".", "_")}.jpg`, type: "jpeg", quality: 80 });
}
await browser.close();
console.log("previews written");
