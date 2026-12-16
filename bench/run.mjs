// Benchmark: run every prompt in bench/prompts.json through the real UI for each engine,
// and record pass/fail, time-to-green, fixes, calls and tokens. Failures are kept.
//   node bench/run.mjs [engines=hybrid,standard] [limit]
import { createRequire } from "node:module";
import { readFile, writeFile, mkdir } from "node:fs/promises";
const { chromium } = createRequire(import.meta.url)("playwright");

const URL_BASE = process.env.URL || "http://localhost:8787";
const engines = (process.argv[2] || "hybrid,standard").split(",");
const limit = Number(process.argv[3] || 999);
const prompts = JSON.parse(await readFile(new URL("./prompts.json", import.meta.url))).slice(0, limit);

const browser = await chromium.launch();
const rows = [];
for (const engine of engines) {
  for (const [i, prompt] of prompts.entries()) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const url = `${URL_BASE}/?engine=${engine}&autorun=1&prompt=${encodeURIComponent(prompt)}`;
    let res;
    try {
      await page.goto(url);
      await page.waitForFunction(() => window.__lwResult, null, { timeout: 300000 });
      res = await page.evaluate(() => window.__lwResult);
    } catch (e) {
      res = { green: false, error: String(e.message || e) };
    }
    await page.close();
    const row = { engine, i, prompt, ...res };
    rows.push(row);
    console.log(`${engine.padEnd(9)} #${String(i).padStart(2)} ${res.green ? "GREEN" : "FAIL "} ${res.ms ? (res.ms / 1000).toFixed(1) + "s" : ""} fixes=${res.fixes ?? "-"} ${res.error || ""}`);
  }
}
await browser.close();

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
await mkdir(new URL("./results/", import.meta.url), { recursive: true });
await writeFile(new URL(`./results/${stamp}.json`, import.meta.url), JSON.stringify(rows, null, 2));

const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : NaN; };
let md = `| Engine | Pass rate | First-try pass | Median time to green | Median fixes | Median output tok/s |\n|---|---|---|---|---|---|\n`;
for (const engine of engines) {
  const r = rows.filter((x) => x.engine === engine);
  const g = r.filter((x) => x.green);
  const first = g.filter((x) => x.fixes === 0);
  const tps = r.filter((x) => x.modelMs).map((x) => x.tokensOut / (x.modelMs / 1000));
  md += `| ${engine} | ${g.length}/${r.length} | ${first.length}/${r.length} | ${(med(g.map((x) => x.ms)) / 1000).toFixed(1)}s | ${med(g.map((x) => x.fixes))} | ${Math.round(med(tps))} |\n`;
}
await writeFile(new URL(`./results/${stamp}.md`, import.meta.url), md);
console.log("\n" + md);
