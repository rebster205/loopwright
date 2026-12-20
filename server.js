// Loopwright server: serves the UI and proxies model calls to Fireworks Nexus.
// No dependencies. Node 20+.
//
//   FIREWORKS_API_KEY=fw_... node server.js        -> live mode (Nexus Auto)
//   node server.js                                  -> demo mode (scripted responses)
//
// Optional:
//   LOOPWRIGHT_MODEL   model id to send (default "auto" = Nexus Auto routing)
//   FIREWORKS_BASE     default https://api.fireworks.ai/inference/v1
//   PORT               default 8787

import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { mockReply } from "./mock.js";

const ROOT = fileURLToPath(new URL("./public/", import.meta.url));
const PORT = Number(process.env.PORT || 8787);
const KEY = process.env.FIREWORKS_API_KEY || "";
const BASE = (process.env.FIREWORKS_BASE || "https://api.fireworks.ai/inference/v1").replace(/\/$/, "");
const DEFAULT_MODEL = process.env.LOOPWRIGHT_MODEL || "auto";
const ULTRA_MODEL = process.env.LOOPWRIGHT_ULTRA_MODEL || "accounts/fireworks/routers/kimi-k3p1-pro-ultrafast";
const STANDARD_MODEL = process.env.LOOPWRIGHT_STANDARD_MODEL || "glm-latest";
const MODE = KEY ? "live" : "demo";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
};

function send(res, status, body, type = "application/json") {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function readBody(req, limit = 2_000_000) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new Error("body too large");
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

async function callNexus({ messages, model, step, max_tokens, temperature, reasoning_effort }) {
  const started = performance.now();
  if (MODE === "demo") {
    const r = await mockReply({ messages, step, model });
    return { ...r, ms: Math.round(performance.now() - started), mode: "demo" };
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    let resp;
    try {
      resp = await fetch(`${BASE}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${KEY}`,
          "Content-Type": "application/json",
          // Keep Nexus Auto on Fireworks-hosted open-weight models (same filter as `nexus auto --providers fireworks`).
          "x-nexus-providers": process.env.LOOPWRIGHT_NEXUS_PROVIDERS || "fireworks",
        },
        body: JSON.stringify({
          model: model || DEFAULT_MODEL,
          messages,
          max_tokens: max_tokens || 12000,
          temperature: temperature ?? 0.3,
          reasoning_effort: reasoning_effort || process.env.LOOPWRIGHT_REASONING_EFFORT || "none",
        }),
      });
    } catch (e) {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }
      throw e;
    }
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      if (resp.status >= 500 && attempt === 0) {
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }
      const msg = data?.error?.message || data?.message || `HTTP ${resp.status}`;
      const err = new Error(msg);
      err.status = resp.status;
      throw err;
    }
    return {
      content: data.choices?.[0]?.message?.content ?? "",
      // With Nexus Auto, `model` names the model that actually served this turn.
      servedModel: data.model || model || DEFAULT_MODEL,
      usage: data.usage || {},
      ms: Math.round(performance.now() - started),
      mode: "live",
    };
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    if (req.method === "GET" && url.pathname === "/api/config") {
      return send(res, 200, { mode: MODE, auto: DEFAULT_MODEL, ultra: ULTRA_MODEL, standard: STANDARD_MODEL });
    }
    if (req.method === "POST" && url.pathname === "/api/chat") {
      const body = await readBody(req);
      if (!Array.isArray(body.messages)) return send(res, 400, { error: "messages required" });
      const out = await callNexus(body);
      return send(res, 200, out);
    }
    if (req.method !== "GET") return send(res, 405, { error: "method not allowed" });

    let p = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, "");
    if (!p || p.endsWith("/")) p += "index.html";
    const file = join(ROOT, p);
    if (!file.startsWith(ROOT)) return send(res, 403, { error: "forbidden" });
    const buf = await readFile(file).catch(() => null);
    if (!buf) return send(res, 404, "Not found", "text/plain");
    return send(res, 200, buf, TYPES[extname(file)] || "application/octet-stream");
  } catch (e) {
    return send(res, e.status || 500, { error: String(e.message || e) });
  }
});

server.listen(PORT, () => {
  console.log(`Loopwright on http://localhost:${PORT}  (mode: ${MODE}, model: ${DEFAULT_MODEL})`);
});
