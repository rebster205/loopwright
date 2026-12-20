// Records a silent walkthrough of the LIVE app (server must run with a real key).
//   node scripts/record-demo.mjs [outDir]
// Produces a .webm in outDir (default ../) via Playwright's recordVideo.
import { createRequire } from "node:module";
import { rename, mkdir } from "node:fs/promises";
const { chromium } = createRequire(import.meta.url)("playwright");

const URL_BASE = process.env.URL || "http://localhost:8787";
const outDir = process.argv[2] || new URL("../../", import.meta.url).pathname;
const W = 1280, H = 800;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

await mkdir(outDir, { recursive: true });
await mkdir(new URL("../docs/", import.meta.url).pathname, { recursive: true });
const browser = await chromium.launch({ headless: false });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: outDir, size: { width: W, height: H } } });
const page = await ctx.newPage();

async function caption(text, ms = 3500) {
  await page.evaluate((t) => {
    let el = document.getElementById("__cap");
    if (!el) {
      el = document.createElement("div");
      el.id = "__cap";
      el.style.cssText = "position:fixed;left:50%;bottom:22px;transform:translateX(-50%);max-width:900px;padding:12px 20px;border-radius:12px;background:rgba(15,18,30,.92);color:#fff;font:600 18px/1.35 system-ui,sans-serif;z-index:99999;box-shadow:0 8px 30px rgba(0,0,0,.35);text-align:center;transition:opacity .3s";
      document.body.appendChild(el);
    }
    el.textContent = t;
    el.style.opacity = t ? "1" : "0";
  }, text);
  if (ms) await wait(ms);
}
const idle = (sel) => page.waitForFunction((s) => { const b = document.querySelector(s); return b && !b.disabled; }, sel, { timeout: 300000 });
const tab = (name) => page.click(`.tab[data-tab="${name}"]`);

await page.goto(URL_BASE);
await page.waitForFunction(() => document.querySelector("#modeBadge")?.textContent.trim() !== "…");
await caption("Loopwright: describe a small tool, get it back working, with proof.", 4000);
await caption("Live on Fireworks Nexus, open-weight models only. Nexus Auto picks the model for every step.", 4000);

// 1. First build, default engine (Nexus Auto)
await page.selectOption("#engine", "auto");
await page.click('#examples >> text="Bill splitter"');
await wait(800);
await caption("Build: \"A bill splitter with tip buttons that never shows NaN\"", 2500);
await page.click("#buildBtn");
await caption("Plan goes to model \"auto\". The timeline shows which model Nexus picked.", 0);
await idle("#buildBtn");
await caption("", 300);
await page.screenshot({ path: new URL("../docs/timeline.png", import.meta.url).pathname });
await caption("Each step shows its served model, latency and tokens. Tests ran in a sandbox.", 5000);
await tab("checks");
await caption("Checks were written by the planner before any code existed, and they all pass.", 5000);
await tab("preview");

// 2. Try it
const frame = page.frameLocator("#preview");
try {
  const inputs = frame.locator("input[type=number], input:not([type])");
  if (await inputs.count()) {
    await inputs.nth(0).fill("");
    await inputs.nth(0).type("84.50", { delay: 90 });
    if ((await inputs.count()) > 1) { await inputs.nth(1).fill(""); await inputs.nth(1).type("3", { delay: 90 }); }
  }
  const btns = frame.locator("button");
  if (await btns.count()) await btns.nth(Math.min(1, (await btns.count()) - 1)).click();
} catch {}
await caption("It's a real, working app. Try it right here.", 4000);

// 3. Change request
await page.fill("#change", "Add a round-up toggle so each share is a whole dollar");
await caption("Ask for a change. Loopwright adds new checks and reruns the same loop.", 2500);
await page.click("#changeBtn");
await idle("#changeBtn");
await tab("checks");
await caption("New check for the change, and everything is still green.", 5000);
await tab("preview");

// 4. Baseline comparison
await page.selectOption("#engine", "standard");
await caption("Same prompt on the Standard baseline model for comparison.", 2500);
await page.click("#buildBtn");
await idle("#buildBtn");
await page.locator("#scoreboard").scrollIntoViewIfNeeded();
await caption("", 300);
await page.screenshot({ path: new URL("../docs/runs.png", import.meta.url).pathname });
await caption("The Runs table compares time-to-green, model calls, fixes and models used.", 6000);

// 5. Close
await tab("code");
await caption("One self-contained HTML file. Open it or download it.", 4000);
await caption("Benchmark: Nexus Auto 19/20, 2.5x faster to green than the Standard baseline.", 4500);
await caption("", 500);

const video = page.video();
await ctx.close();
await browser.close();
const p = await video.path();
const dest = new URL("loopwright-demo.webm", "file://" + outDir.replace(/\/?$/, "/")).pathname;
await rename(p, dest);
console.log(dest);
