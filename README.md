# Loopwright

**Describe a small tool. Get it back working, with proof.**

Loopwright turns one sentence into a single-file web app, then tests it in a sandbox and fixes it until every check passes. You watch each step happen, see which model handled it, and see how long it took.

It's built for the Fireworks Ultra-fast Buildathon (Indie Team track) on **Fireworks Nexus**.

## Why

Code that a model writes in one shot often looks right but breaks on the first edge case. A coding agent fixes that by looping: plan, write, run, read the error, fix. Every pass through that loop waits on a model, so the loop is only as fast as the model behind it.

Loopwright makes that loop visible and puts it in anyone's hands. It doesn't need an IDE or a terminal.

## Results (live, Dec 20, 2026, open-weight models only)

20 held-out prompts per engine, run through the real UI by `bench/run.mjs`. Failures are kept in `bench/results/`.

| Engine | Pass rate | First-try pass | Median time to green | Median output tok/s |
|---|---|---|---|---|
| **Nexus Auto for every step (default)** | **19/20** | **13/20** | **5.9s** | **1377** |
| Hybrid: Nexus Auto plans, Ultra-fast loops (after tuning) | 16/20 | 13/20 | 10.7s | 625 |
| Hybrid, first live run | 13/20 | 9/20 | 10.8s | 673 |
| Standard baseline (`glm-latest` → glm-5p3) | 17/20 | 10/20 | 15.0s | 259 |

Nexus Auto everywhere passed more prompts than the Standard baseline and reached green **2.5× faster**, with about 5× the output speed. Hybrid was the original design. After a tuning pass it went from 13/20 to 16/20, and it is still an option in the engine menu, but the numbers made Nexus Auto the default. In the tuned Hybrid run, one prompt hit the Nexus plan's 5-hour usage cap and one timed out; both count as failures.

## How it was built

Development ran through **Fireworks Nexus**: an OpenCode coding agent connected with `nexus opencode` to Nexus Auto, with routing limited to Fireworks-hosted open-weight models (`nexus auto --providers fireworks`). The agent ran the live benchmark, read the failures and made the fixes in the git history: disabling hidden reasoning tokens on loop calls, larger token budgets, stricter planner rules for checks, tolerant JSON parsing with one plan retry, low reasoning effort for the fixer, and one retry on network or 5xx errors.

## How it works

```
 your sentence
      │
      ▼
  1. PLAN    Nexus Auto ─► spec + element contract + 3-6 executable checks
      │
      ▼
  2. BUILD   Ultra-fast ─► one self-contained HTML file
      │
      ▼
  3. TEST    local, sandboxed iframe ─► runs every check, captures console errors
      │   all green? ──► done, show preview
      ▼ no
  4. FIX     Ultra-fast ─► failing checks + errors + code ─► corrected file ─► back to 3 (max 3 fixes)
      │
      ▼
  5. CHANGE  "add a round-up toggle" ─► new checks + updated file ─► back to 3
```

* **Planning goes to Nexus Auto (`model: "auto"`).** Nexus picks the model for each turn, and the response's `model` field names the model that actually served it. Loopwright shows that name on every step (for example `auto → glm-5p3`).
* **The tight loop goes to an Ultra-fast model** (`accounts/fireworks/routers/kimi-k3p1-pro-ultrafast`). Build and fix are the steps that repeat, so that's where speed pays off most.
* **Checks are executable JavaScript.** They type into inputs, click buttons and assert on real output. They run in a sandboxed iframe with no same-origin access. The planner writes them before any code exists, so the builder can't grade its own work.
* **The Runs table** lets you run the same prompt with a different engine (Hybrid, Nexus Auto everywhere, Ultra-fast everywhere, or a Standard baseline) and compare time-to-green, calls and fixes.

## Run it

Needs Node 20+ and no packages.

```bash
# Live, through Fireworks Nexus
FIREWORKS_API_KEY=fw_... npm start
# open http://localhost:8787

# Demo mode (no key): scripted replies that show the full loop, including one real fix
npm start
```

Optional environment variables:

| Variable | Default | Purpose |
|---|---|---|
| `LOOPWRIGHT_MODEL` | `auto` | Model used for "Nexus Auto" steps |
| `LOOPWRIGHT_ULTRA_MODEL` | `accounts/fireworks/routers/kimi-k3p1-pro-ultrafast` | Ultra-fast model for build/fix |
| `LOOPWRIGHT_STANDARD_MODEL` | `glm-latest` | Baseline for comparison runs |
| `FIREWORKS_BASE` | `https://api.fireworks.ai/inference/v1` | OpenAI-compatible base URL |
| `PORT` | `8787` | |

The key stays on the server. The browser only talks to `/api/chat`.

## Benchmark

`bench/prompts.json` holds 20 small-app requests that are never used for prompt tuning. `bench/run.mjs` runs each one through the real UI on every engine you name, then records pass/fail, the number of fixes, time-to-green, model calls and tokens. It writes `bench/results/<timestamp>.json` and a summary table. Failed runs are recorded too.

```bash
FIREWORKS_API_KEY=fw_... npm start &
node bench/run.mjs auto,hybrid,standard 20
```

## Files

* `server.js`: static server and a proxy to the Fireworks OpenAI-compatible Chat Completions API. It reports the served model, the token usage and the latency for each call.
* `public/app.js`: the loop, the prompts, the sandboxed test harness and the UI.
* `mock.js`: the scripted demo-mode replies. The badge in the header always says when demo mode is on.
* `test/`: unit tests (`npm test`).

## Limits

* Apps are single-file HTML/CSS/JS with no network access, by design. That's what makes them testable in a sandbox and shareable as one file.
* Checks cover behavior the planner thought of. They raise confidence, but they don't prove the app is correct.

MIT licensed.
