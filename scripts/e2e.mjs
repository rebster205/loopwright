import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const url = process.env.URL || "http://localhost:8787";
const out = process.argv[2] || "shot.png";
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 860 } });
p.on("pageerror", e => console.log("PAGEERROR", e.message));
await p.goto(url);
await p.waitForSelector("#engine option", { state: "attached" });
await p.click(".chip >> nth=0");
await p.click("#buildBtn");
await p.waitForSelector("#timeline li:has-text('green'), #timeline li:has-text('stopped'), #timeline li:has-text('error')", { timeout: 240000 });
console.log(await p.locator("#timeline").innerText());
console.log("CHECKS", await p.locator("#checkCount").innerText());
await p.screenshot({ path: out });
if (process.env.CHANGE) {
  await p.fill("#change", process.env.CHANGE);
  await p.click("#changeBtn");
  await p.waitForFunction(() => [...document.querySelectorAll('#timeline li')].slice(-1)[0]?.textContent.match(/green|stopped|error/) && document.querySelectorAll('#timeline li').length > 6, null, { timeout: 240000 });
  console.log(await p.locator("#scoreboard").innerText());
  await p.screenshot({ path: out.replace(".png", "-2.png") });
}
await b.close();
