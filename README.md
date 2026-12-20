# Loopwright

**Describe a small tool. Get it back working, with proof.**

Loopwright turns one sentence into a single-file web app, then tests it in a sandbox and fixes it until every check passes. You watch each step happen, see which model handled it, and see how long it took.

Built for the Fireworks Ultra-fast Buildathon (Indie track, open-weight models only) on **Fireworks Nexus**.

## Why

Code that a model writes in one shot often looks right but breaks on the first edge case. A coding agent fixes that by looping: plan, write, run, read the error, fix. Every pass through that loop waits on a model, so the loop is only as fast as the model behind it.

Loopwright makes that loop visible and puts it in anyone's hands. It doesn't need an IDE or a terminal.

## Results (live, Dec 20, 2026, open-weight models only)

20 prompts per engine (`bench/prompts.json`), each run through the real UI by `bench/run.mjs` against live Fireworks models. Failures count and are kept.

| Engine | Pass rate | First-try pass | Median time to a working app | Median output tok/s |
|---|---|---|---|---|
| **Nexus Auto for every step (default)** | **19/20** | **13/20** | **5.9s** | **1377** |
| Standard baseline (`glm-latest`, served by glm-5p3) | 17/20 | 10/20 | 15.0s | 259 |
| Hybrid: Nexus Auto plans, Ultra-fast builds and fixes (after tuning) | 16/20 | 13/20 | 10.7s | 625 |
| Hybrid, first live run | 13/20 | 9/20 | 10.8s | 673 |

* **Nexus Auto beat our own hand-routed Hybrid.** Hybrid was the original design (Auto plans, a fixed Ultra-fast model loops). Letting Nexus Auto pick the model for every turn was more reliable and faster, so it is now the default. Hybrid stays in the engine menu.
* Against the Standard baseline, Nexus Auto passed 2 more apps, reached a working app **2.5× faster** (median 5.9s vs 15.0s) and produced output about **5× faster**.
* How to read the metrics:
  * **Pass rate:** runs where every check passed within 3 fix rounds.
  * **First-try pass:** runs that passed with no fix round.
  * **Median time to a working app:** median over the passing runs only, from pressing Build to all checks passing (model time plus testing).
  * **Median output tok/s:** median over all runs that made model calls, of output tokens divided by total model time in that run.
* Raw results: [Nexus Auto, Standard and first Hybrid run](bench/results/2026-12-20T18-07-56-508Z.md) ([JSON](bench/results/2026-12-20T18-07-56-508Z.json)) and [tuned Hybrid run](bench/results/2026-12-20T18-30-18-873Z.md) ([JSON](bench/results/2026-12-20T18-30-18-873Z.json)). Earlier tuning runs are in the same folder.
* Honest notes: the Nexus Auto and Standard rows come from the run before the Hybrid tuning commits; the tuned Hybrid row comes from the run after them. The tuning was done by looking at failures on these same 20 prompts, so this is not a strictly held-out set. In the tuned Hybrid run, 1 prompt failed because the free Nexus plan hit its 5-hour usage cap and 1 timed out; both count as failures.

## How Nexus is used

**1. In the product.** Every model call goes to the Fireworks OpenAI-compatible API with `model: "auto"` (Nexus Auto) and the header `x-nexus-providers: fireworks`, which keeps routing on open-weight models. Nexus picks the model for each turn, and the response's `model` field names the model that actually served it. Loopwright shows that on every step of the timeline (for example `auto → deepseek-v4p1-flash-1214-ultrafast`), with its latency and tokens, and the Runs table lists the models each run used.

**2. In development.** After Nexus was set up, the coding work ran through an OpenCode agent connected to Nexus Auto, with routing limited to Fireworks-hosted open-weight models:

```bash
nexus login
nexus auto --providers fireworks                 # open-weight models only
nexus opencode on --model auto --config-path ./opencode.json
OPENCODE_CONFIG=./opencode.json opencode run -m nexus-fireworks/auto "<task>"
```

The generated `opencode.json` (key redacted, kept out of git):

```json
{
  "model": "nexus-fireworks/auto",
  "provider": {
    "nexus-fireworks": {
      "npm": "@ai-sdk/openai-compatible",
      "options": {
        "apiKey": "fw_<redacted>",
        "baseURL": "https://api.fireworks.ai/inference/v1",
        "headers": { "x-nexus-providers": "fireworks" }
      },
      "models": { "auto": { "name": "Nexus Auto" } }
    }
  }
}
```

The agent started the server live, ran the benchmark, read the failures and made these fixes (see the git history): no hidden reasoning tokens on loop calls and larger token budgets (`8e2b090`), stricter planner rules for checks (`ff838b2`), tolerant JSON parsing with one plan retry (`a76516f`), low reasoning effort for the fixer on fixed loop models such as Ultra-fast (`9594211`, later limited to non-Auto engines in `17d8170`), and one retry on network or 5xx errors (`c6212cc`).

## How it works

```
 your sentence
      │
      ▼
  1. PLAN    Nexus Auto ─► spec + element contract + 3-6 executable checks
      │
      ▼
  2. BUILD   Nexus Auto ─► one self-contained HTML file
      │
      ▼
  3. TEST    local, sandboxed iframe ─► runs every check, captures console errors
      │   all green? ──► done, show preview
      ▼ no
  4. FIX     Nexus Auto ─► failing checks + errors + code ─► corrected file ─► back to 3 (max 3 fixes)
      │
      ▼
  5. CHANGE  "add a round-up toggle" ─► new checks + updated file ─► back to 3
```

* **Every step goes to Nexus Auto (`model: "auto"`) by default.** The engine menu can switch the build and fix steps to an Ultra-fast model (`accounts/fireworks/routers/kimi-k3p1-pro-ultrafast`, the Hybrid engine), run everything on Ultra-fast, or use a Standard baseline.
* **Checks are executable JavaScript.** They type into inputs, click buttons and assert on real output. They run in a sandboxed iframe with no same-origin access. The planner writes them before any code exists, so the builder can't grade its own work.
* **The Runs table** lets you run the same prompt on another engine and compare time to green, model calls, fixes and models used.

## Quick start

Needs Node 20.6+ and no runtime packages.

```bash
git clone https://github.com/rebster205/loopwright.git
cd loopwright

# Live, through Fireworks Nexus
FIREWORKS_API_KEY=fw_... npm start
# open http://localhost:8787

# Demo mode (no key): scripted replies that show the full loop, including one real fix.
# The header badge says "Demo mode · scripted replies" so it is never mistaken for live results.
npm start
```

Optional environment variables:

| Variable | Default | Purpose |
|---|---|---|
| `LOOPWRIGHT_MODEL` | `auto` | Model used for "Nexus Auto" steps |
| `LOOPWRIGHT_ULTRA_MODEL` | `accounts/fireworks/routers/kimi-k3p1-pro-ultrafast` | Ultra-fast model for the Hybrid and Ultra-fast engines |
| `LOOPWRIGHT_STANDARD_MODEL` | `glm-latest` | Baseline for comparison runs |
| `LOOPWRIGHT_REASONING_EFFORT` | `none` | Reasoning effort for calls that don't set their own |
| `LOOPWRIGHT_NEXUS_PROVIDERS` | `fireworks` | Sent as `x-nexus-providers`, so Nexus Auto only routes to Fireworks-hosted open-weight models |
| `FIREWORKS_BASE` | `https://api.fireworks.ai/inference/v1` | OpenAI-compatible base URL |
| `PORT` | `8787` | |

The key stays on the server. The browser only talks to `/api/chat`.

## Run the benchmark

```bash
npm install                       # Playwright, used only by the benchmark
npx playwright install chromium
FIREWORKS_API_KEY=fw_... npm start &
node bench/run.mjs auto,hybrid,standard 20
```

`bench/run.mjs` opens the real UI for each prompt and engine, waits for the result, and records pass/fail, fixes, time to green, model calls, tokens and the models used. It writes `bench/results/<timestamp>.json` and a summary table (`.md`).

Unit tests: `npm test`.

## Files

* `server.js`: static server and a proxy to the Fireworks OpenAI-compatible Chat Completions API. It reports the served model, the token usage and the latency for each call.
* `public/app.js`: the loop, the prompts, the sandboxed test harness and the UI.
* `mock.js`: the scripted demo-mode replies. The badge in the header always says when demo mode is on.
* `test/`: unit tests (`npm test`).

## Limits

* Each prompt ran once per engine, so small differences (one or two apps) are within run-to-run noise. The 2.5× time gap is the clearer signal.
* "Pass" means passing the checks that Loopwright's own planner wrote for that app. Checks cover behavior the planner thought of. They raise confidence, but they don't prove the app is correct.
* The prompts were also used to find and fix failures during development, so they are not a strictly held-out test set.
* Apps are single-file HTML/CSS/JS with no network access, by design. That's what makes them testable in a sandbox and shareable as one file.
* The benchmark needs Playwright (a dev dependency, installed by `npm install`); the app itself has no runtime dependencies.

MIT licensed.
