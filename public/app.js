// Loopwright client: runs the plan -> build -> test -> fix loop.
// Model calls go through /api/chat (Fireworks Nexus). Tests run locally in a sandboxed iframe.

import { fenced, parseJsonLoose, shortModel, withHarness } from "./lib.js";

const $ = (s) => document.querySelector(s);
const MAX_FIXES = 3;

const EXAMPLES = [
  ["Bill splitter", "A bill splitter with tip buttons that never shows NaN"],
  ["Pomodoro", "A pomodoro timer with start, pause, reset and a session counter"],
  ["Cooking converter", "A unit converter for cooking: cups, tablespoons, and grams of flour and sugar"],
  ["Password coach", "A password strength meter that explains exactly what to fix"],
  ["Habit grid", "A habit tracker grid for 7 habits over 30 days with streak counts"],
];

let CFG = { mode: "demo", auto: "auto", ultra: "", standard: "glm-latest" };
let ENGINES = {};
let state = null; // { plan, html, checks, results, engine, steps:[], t0 }
const runs = [];

// ---------- prompts ----------
const PLAN_SYS = `You are the planner inside Loopwright, which turns a short request into a small, working, single-file web app and proves it works with automated checks.
Return ONLY one \`\`\`json block with this shape:
{"title": str, "summary": str (one sentence), "contract": [str] (every element id the app must use, as "#id: what it is"), "features": [str] (3-6), "checks": [{"name": str, "js": str}] (3-6)}
Rules for checks:
- Each "js" is a JavaScript expression evaluated in the app page after it loads, in order, on the same page. It must evaluate to true (or a Promise of true) when the feature works.
- Use only ids from "contract". To type into an input: set .value then dispatchEvent(new Event('input',{bubbles:true})). Await ~50ms with a Promise before reading results.
- Async checks must be an async IIFE: (async()=>{ ... return bool })()
- Test real behaviour (computed outputs, state changes, edge cases like empty or zero input), not just that elements exist. At most one existence check.
- To assert outputs never show NaN/Infinity/undefined, read the specific output elements' textContent, NOT document.body.innerText (headings or labels may legitimately contain the word NaN).
- When a check asserts a status label or text format, use the exact values defined in "contract"; define them there explicitly (e.g. "values: idle, running, paused, done") instead of inventing labels in checks.
- Timing checks must be feasible: allow up to 1500ms waits. Do not require a default MM:SS countdown to visibly change in under 1 second (it may round up while running). To test completion, set a tiny duration and wait longer than that duration (e.g. 0.01 minutes, then wait 1200ms). Never wait more than 2000ms in one check.
- No network, no alert/confirm/prompt.`;

const BUILD_SYS = `You are the builder inside Loopwright. Write the complete app as ONE self-contained HTML file in a single \`\`\`html block.
Rules: no external scripts, fonts, images or network calls; inline CSS and JS; use exactly the element ids in the contract; it must pass every check; polished, modern, accessible UI that fits any viewport; no alert/confirm/prompt. Output only the code block.`;

const FIX_SYS = `You are the fixer inside Loopwright. Automated checks failed on the app below. Find the root cause and return the COMPLETE corrected HTML file in one \`\`\`html block, preceded by one short sentence naming the bug. Keep everything that already works. Do not weaken or work around the checks; fix the app. Make the app satisfy each failing check literally: emit the exact status labels and number formats the check expects, keep the forbidden words out of the elements it inspects, and make timers reach the expected state within the check's wait.`;

const CHANGE_SYS = `You are the builder inside Loopwright, applying a user's change request to an existing app.
Return two blocks, in order:
1) a \`\`\`json block {"checks":[{"name":str,"js":str}]} with 1-2 NEW checks that prove the change works (same rules as before: expressions evaluated in page, use ids, async IIFE when waiting), or {"checks":[]} for a purely visual change;
2) a \`\`\`html block with the COMPLETE updated file. Keep all existing ids and behaviour so existing checks still pass.`;

// ---------- helpers ----------
async function chat(step, messages) {
  const model = ENGINES[state.engine].models[step === "plan" ? "plan" : "loop"];
  const li = addStep(step, "running", model === "auto" ? "Nexus Auto choosing…" : shortModel(model));
  let res, data;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step, model, messages, max_tokens: step === "plan" ? 8000 : 16000, reasoning_effort: step === "fix" && model !== "auto" ? "low" : undefined }),
      });
      data = await res.json().catch(() => ({}));
    } catch (e) {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 300));
        continue;
      }
      finishStep(li, { status: "bad", note: String(e.message || e) });
      throw e;
    }
    if (!res.ok && res.status >= 500 && attempt === 0) {
      await new Promise((r) => setTimeout(r, 300));
      continue;
    }
    break;
  }
  if (!res.ok) {
    finishStep(li, { status: "bad", note: data.error || "request failed" });
    throw new Error(data.error || "request failed");
  }
  const rec = { step, model: data.servedModel, routedFrom: model, ms: data.ms, usage: data.usage || {} };
  state.steps.push(rec);
  finishStep(li, { status: "ok", model: data.servedModel, routed: model === "auto", ms: data.ms, usage: data.usage });
  renderStats();
  return data.content;
}

// ---------- test runner ----------
function runChecks(html, checks) {
  return new Promise((resolve) => {
    const frame = $("#testbed");
    let done = false;
    const finish = (payload) => {
      if (done) return;
      done = true;
      window.removeEventListener("message", onMsg);
      resolve(payload);
    };
    const onMsg = (ev) => {
      if (ev.source !== frame.contentWindow) return;
      const d = ev.data || {};
      if (d.type === "lw-ready") frame.contentWindow.postMessage({ type: "lw-run", checks }, "*");
      if (d.type === "lw-result") finish(d);
    };
    window.addEventListener("message", onMsg);
    setTimeout(() => finish({ results: checks.map((c) => ({ name: c.name, pass: false, why: "page did not load or hung" })), errors: [] }), 6000 + checks.length * 3200);
    frame.srcdoc = withHarness(html);
  });
}

async function testStep() {
  const li = addStep("test", "running", `${state.checks.length} checks in sandbox`);
  const t = performance.now();
  const r = await runChecks(state.html, state.checks);
  const ms = Math.round(performance.now() - t);
  state.results = r.results;
  const passed = r.results.filter((x) => x.pass).length;
  const green = passed === r.results.length && r.results.length > 0;
  state.steps.push({ step: "test", ms, local: true });
  finishStep(li, { status: green ? "ok" : "bad", ms, note: `${passed}/${r.results.length} passing${r.errors.length ? ` · ${r.errors.length} console error(s)` : ""}` });
  renderChecks();
  return { green, ...r };
}

// ---------- the loop ----------
async function build() {
  const prompt = $("#prompt").value.trim();
  if (!prompt) return $("#prompt").focus();
  state = { prompt, engine: $("#engine").value, steps: [], t0: performance.now(), fixes: 0, html: "", checks: [] };
  $("#timeline").innerHTML = "";
  $("#checks").innerHTML = "";
  setBusy(true);
  try {
    const planMessages = [
      { role: "system", content: PLAN_SYS },
      { role: "user", content: prompt },
    ];
    const planText = await chat("plan", planMessages);
    let plan;
    try {
      plan = parseJsonLoose(fenced(planText, "json"));
    } catch (e) {
      const retryText = await chat("plan", [
        ...planMessages,
        { role: "assistant", content: planText },
        { role: "user", content: `Your reply was not valid JSON (${e.message}). Return ONLY the corrected plan as one \`\`\`json block.` },
      ]);
      plan = parseJsonLoose(fenced(retryText, "json"));
    }
    state.plan = plan;
    state.checks = (plan.checks || []).filter((c) => c && c.js);
    renderChecks();

    const buildText = await chat("build", [
      { role: "system", content: BUILD_SYS },
      { role: "user", content: `Request: ${prompt}\n\nPlan:\n${JSON.stringify(plan, null, 2)}` },
    ]);
    state.html = fenced(buildText, "html") || "";
    show(state.html);
    await loopUntilGreen();
  } catch (e) {
    addStep("error", "bad", String(e.message || e));
    window.__lwResult = { green: false, error: String(e.message || e) };
  } finally {
    setBusy(false);
  }
}

async function loopUntilGreen() {
  let r = await testStep();
  while (!r.green && state.fixes < MAX_FIXES) {
    state.fixes++;
    const failing = r.results.filter((x) => !x.pass).map((x) => `- ${x.name}: ${x.why}\n  check: ${(state.checks.find((c) => c.name === x.name) || {}).js}`).join("\n");
    const fixText = await chat("fix", [
      { role: "system", content: FIX_SYS },
      { role: "user", content: `Failing checks:\n${failing}\n\nConsole errors:\n${r.errors.join("\n") || "(none)"}\n\nCurrent app:\n\`\`\`html\n${state.html}\n\`\`\`` },
    ]);
    const next = fenced(fixText, "html");
    if (next) state.html = next;
    const why = fixText.split("```")[0].trim();
    if (why) annotateLast(why.slice(0, 160));
    show(state.html);
    r = await testStep();
  }
  const total = Math.round(performance.now() - state.t0);
  if (r.green) {
    addStep("green", "ok", `Working and verified in ${(total / 1000).toFixed(1)}s`);
  } else {
    addStep("stopped", "bad", `Still failing after ${MAX_FIXES} fixes. Try a change request or another engine.`);
  }
  recordRun(r.green ? total : null);
  // Exposed for the benchmark runner (bench/run.mjs).
  const calls = state.steps.filter((s) => !s.local);
  window.__lwResult = {
    green: r.green,
    ms: total,
    fixes: state.fixes,
    calls: calls.length,
    modelMs: calls.reduce((a, s) => a + s.ms, 0),
    tokensIn: calls.reduce((a, s) => a + (s.usage.prompt_tokens || 0), 0),
    tokensOut: calls.reduce((a, s) => a + (s.usage.completion_tokens || 0), 0),
    models: [...new Set(calls.map((s) => shortModel(s.model)))],
    checks: (r.results || []).map((x) => ({ name: x.name, pass: x.pass, why: x.why })),
    title: state.plan?.title || "",
  };
  $("#changePanel").hidden = false;
}

async function applyChange() {
  const req = $("#change").value.trim();
  if (!req || !state?.html) return;
  state.t0 = performance.now();
  state.steps = [];
  state.fixes = 0;
  state.engine = $("#engine").value;
  const d = document.createElement("li");
  d.className = "divider";
  d.textContent = "Change requested: " + req;
  $("#timeline").appendChild(d);
  setBusy(true);
  try {
    const text = await chat("change", [
      { role: "system", content: CHANGE_SYS },
      { role: "user", content: `Change request: ${req}\n\nExisting checks:\n${JSON.stringify(state.checks)}\n\nCurrent app:\n\`\`\`html\n${state.html}\n\`\`\`` },
    ]);
    const j = fenced(text, "json");
    try {
      const add = (parseJsonLoose(j || "{}").checks || []).filter((c) => c && c.js);
      state.checks.push(...add);
    } catch { /* keep existing checks */ }
    const html = fenced(text, "html");
    if (html) state.html = html;
    show(state.html);
    renderChecks();
    await loopUntilGreen();
    $("#change").value = "";
  } catch (e) {
    addStep("error", "bad", String(e.message || e));
  } finally {
    setBusy(false);
  }
}

// ---------- rendering ----------
function addStep(step, status, note) {
  const li = document.createElement("li");
  li.innerHTML = `<div class="top"><span class="dot ${status === "running" ? "run" : status}"></span><span class="step"></span><span class="ms"></span></div><div class="note"></div>`;
  li.querySelector(".step").textContent = step;
  li.querySelector(".note").textContent = note || "";
  $("#timeline").appendChild(li);
  li.scrollIntoView({ block: "nearest" });
  return li;
}

function finishStep(li, { status, model, routed, ms, usage, note }) {
  li.querySelector(".dot").className = "dot " + status;
  if (ms != null) li.querySelector(".ms").textContent = (ms / 1000).toFixed(2) + "s";
  if (note) li.querySelector(".note").textContent = note;
  if (model) {
    const tok = usage ? `${usage.prompt_tokens ?? "?"} in / ${usage.completion_tokens ?? "?"} out` : "";
    li.querySelector(".note").textContent = tok;
    const tag = document.createElement("span");
    tag.className = "model";
    tag.textContent = (routed ? "auto → " : "") + shortModel(model);
    li.appendChild(tag);
  }
}

function annotateLast(text) {
  const items = $("#timeline").querySelectorAll("li");
  const li = items[items.length - 1];
  const n = document.createElement("div");
  n.className = "note";
  n.textContent = text;
  li.appendChild(n);
}

function renderStats() {
  const calls = state.steps.filter((s) => !s.local);
  const tokens = calls.reduce((a, s) => a + (s.usage.completion_tokens || 0), 0);
  const modelMs = calls.reduce((a, s) => a + s.ms, 0);
  const tps = modelMs ? Math.round(tokens / (modelMs / 1000)) : 0;
  const models = [...new Set(calls.map((s) => shortModel(s.model)))];
  $("#stats").innerHTML = `<div class="stat"><b>${calls.length}</b><span>model calls</span></div><div class="stat"><b>${tps}</b><span>output tok/s</span></div><div class="stat"><b>${models.length}</b><span>models used</span></div>`;
}

function renderChecks() {
  const ul = $("#checks");
  ul.innerHTML = "";
  const results = state.results || [];
  state.checks.forEach((c) => {
    const r = results.find((x) => x.name === c.name);
    const li = document.createElement("li");
    li.innerHTML = `<span class="dot ${r ? (r.pass ? "ok" : "bad") : ""}"></span><div><div class="n"></div><div class="why"></div></div>`;
    li.querySelector(".n").textContent = c.name;
    li.querySelector(".why").textContent = r && !r.pass ? r.why : "";
    ul.appendChild(li);
  });
  const passed = results.filter((x) => x.pass).length;
  $("#checkCount").textContent = state.checks.length ? `${passed}/${state.checks.length}` : "";
}

function show(html) {
  $("#empty").hidden = !!html;
  $("#preview").srcdoc = html;
  $("#code").textContent = html;
  $("#openBtn").disabled = $("#dlBtn").disabled = !html;
}

function recordRun(greenMs) {
  const calls = state.steps.filter((s) => !s.local);
  runs.push({
    engine: ENGINES[state.engine].label,
    green: greenMs ? (greenMs / 1000).toFixed(1) + "s" : "not green",
    calls: calls.length,
    fixes: state.fixes,
    models: [...new Set(calls.map((s) => shortModel(s.model)))].join(", "),
  });
  const tb = $("#scoreboard tbody");
  tb.innerHTML = "";
  runs.slice(-8).forEach((r) => {
    const tr = document.createElement("tr");
    for (const k of ["engine", "green", "calls", "fixes", "models"]) {
      const td = document.createElement("td");
      td.textContent = r[k];
      if (k === "models") td.className = "models";
      tr.appendChild(td);
    }
    tb.appendChild(tr);
  });
}

function setBusy(b) {
  $("#buildBtn").disabled = b;
  $("#changeBtn").disabled = b;
  $("#buildBtn").textContent = b ? "Working…" : "Build it";
}

// ---------- wiring ----------
document.querySelectorAll(".tab").forEach((t) =>
  t.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x === t));
    document.querySelectorAll(".view").forEach((v) => (v.hidden = v.id !== "view-" + t.dataset.tab));
  })
);
$("#buildBtn").addEventListener("click", build);
$("#changeBtn").addEventListener("click", applyChange);
$("#prompt").addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) build(); });
$("#change").addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) applyChange(); });
$("#openBtn").addEventListener("click", () => window.open(URL.createObjectURL(new Blob([state.html], { type: "text/html" }))));
$("#dlBtn").addEventListener("click", () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([state.html], { type: "text/html" }));
  a.download = (state.plan?.title || "app").toLowerCase().replace(/[^a-z0-9]+/g, "-") + ".html";
  a.click();
});
for (const ex of EXAMPLES) {
  const c = document.createElement("button");
  c.className = "chip";
  c.textContent = ex[0];
  c.title = ex[1];
  c.addEventListener("click", () => { $("#prompt").value = ex[1]; });
  $("#examples").appendChild(c);
}

(async () => {
  CFG = await fetch("/api/config").then((r) => r.json()).catch(() => CFG);
  ENGINES = {
    auto: { label: "Nexus Auto", models: { plan: CFG.auto, loop: CFG.auto } },
    hybrid: { label: "Hybrid", models: { plan: CFG.auto, loop: CFG.ultra } },
    ultra: { label: "Ultra-fast", models: { plan: CFG.ultra, loop: CFG.ultra } },
    standard: { label: "Standard", models: { plan: CFG.standard, loop: CFG.standard } },
  };
  const labels = {
    auto: "Nexus Auto for every step (default)",
    hybrid: "Hybrid: Nexus Auto plans, Ultra-fast loops",
    ultra: "Ultra-fast for every step",
    standard: `Standard (${shortModel(CFG.standard)}) baseline`,
  };
  $("#engine").innerHTML = Object.keys(ENGINES).map((k) => `<option value="${k}">${labels[k]}</option>`).join("");
  const b = $("#modeBadge");
  b.className = "badge " + CFG.mode;
  b.textContent = CFG.mode === "live" ? "Live · Fireworks Nexus" : "Demo mode · scripted replies";
  // ?engine=hybrid&prompt=...&autorun=1 lets the benchmark drive the real UI.
  const q = new URLSearchParams(location.search);
  if (q.get("engine") && ENGINES[q.get("engine")]) $("#engine").value = q.get("engine");
  if (q.get("prompt")) $("#prompt").value = q.get("prompt");
  if (q.get("autorun") === "1") build();
})();
