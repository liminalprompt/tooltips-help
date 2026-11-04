// Renders reel.html to reel.mp4. Usage: node render.mjs [fps] [duration]
import { chromium } from "playwright";
import { mkdirSync, rmSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";

const FPS = Number(process.argv[2] ?? 24);
const DUR = Number(process.argv[3] ?? 56.5);
const W = 1080, H = 1920;
const frames = Math.round(FPS * DUR);

rmSync("frames", { recursive: true, force: true });
mkdirSync("frames");
const browser = await chromium.launch({ channel: "chrome", chromiumSandbox: true });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await page.goto(`file://${process.cwd()}/reel.html`);
await page.waitForTimeout(300);
const t0 = Date.now();
for (let i = 0; i < frames; i++) {
  const t = i / FPS;
  await page.evaluate((tt) => window.seek(tt), t);
  await page.screenshot({ path: `frames/f${String(i).padStart(5, "0")}.jpg`, type: "jpeg", quality: 90 });
  if (i % 120 === 0) console.log(`frame ${i}/${frames} t=${t.toFixed(1)}s (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
}
await browser.close();

const audio = existsSync("audio/vo.m4a") ? ["-i", "audio/vo.m4a", "-c:a", "aac"] : [];
execSync(["ffmpeg", "-y", "-framerate", FPS, "-i", "frames/f%05d.jpg", ...audio, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-movflags", "+faststart", "-t", DUR, "reel.mp4"].join(" "), { stdio: "inherit" });
console.log("wrote reel.mp4");
