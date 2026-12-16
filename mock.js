// Demo mode: scripted replies so the full loop can be shown without an API key.
// The first build deliberately ships one bug so the test -> fix loop is visible.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PLAN = {
  title: "Split the Bill",
  summary: "Enter a bill, a tip percentage and the number of people; see the tip, the total and each person's share update as you type.",
  features: [
    "Bill amount, tip % and people inputs",
    "Quick tip buttons for 15%, 18%, 20%",
    "Live tip, total and per-person share",
    "Never shows NaN or Infinity",
  ],
  checks: [
    { name: "Inputs exist", js: "!!document.querySelector('#bill') && !!document.querySelector('#tip') && !!document.querySelector('#people')" },
    { name: "$100, 20%, 4 people -> $30.00 each", js: "(async()=>{const s=(id,v)=>{const e=document.querySelector(id);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}))};s('#bill','100');s('#tip','20');s('#people','4');await new Promise(r=>setTimeout(r,50));return document.querySelector('#each').textContent.includes('30.00')})()" },
    { name: "Quick tip button sets 18%", js: "(async()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim().startsWith('18'));if(!b)return false;b.click();await new Promise(r=>setTimeout(r,50));return document.querySelector('#tip').value==='18'})()" },
    { name: "0 people never shows NaN/Infinity", js: "(async()=>{const e=document.querySelector('#people');e.value='0';e.dispatchEvent(new Event('input',{bubbles:true}));await new Promise(r=>setTimeout(r,50));return !/NaN|Infinity/.test(document.body.textContent)})()" },
  ],
};

const css = `*{box-sizing:border-box}body{margin:0;font:16px/1.4 system-ui,sans-serif;background:#0f1115;color:#eef;display:grid;place-items:center;min-height:100vh}
.card{background:#181b22;border:1px solid #2a2f3a;border-radius:16px;padding:24px;width:min(360px,92vw)}
h1{font-size:20px;margin:0 0 16px}label{display:block;font-size:13px;color:#9aa3b2;margin:12px 0 4px}
input{width:100%;padding:10px 12px;border-radius:10px;border:1px solid #2a2f3a;background:#0f1115;color:#eef;font-size:16px}
.row{display:flex;gap:8px;margin-top:8px}button{flex:1;padding:8px;border-radius:10px;border:1px solid #3a4152;background:#222735;color:#eef;cursor:pointer}
button:hover{background:#2d3445}.out{margin-top:18px;display:grid;grid-template-columns:1fr auto;gap:6px 12px}
.out b{font-size:22px;color:#ffb86b}`;

const body = (calc) => `<!doctype html><html><head><meta charset="utf-8"><title>Split the Bill</title><style>${css}</style></head><body>
<div class="card"><h1>Split the Bill</h1>
<label for="bill">Bill amount ($)</label><input id="bill" type="number" min="0" step="0.01" value="0">
<label for="tip">Tip %</label><input id="tip" type="number" min="0" value="18">
<div class="row"><button data-t="15">15%</button><button data-t="18">18%</button><button data-t="20">20%</button></div>
<label for="people">People</label><input id="people" type="number" min="1" value="1">
<div class="out"><span>Tip</span><span id="tipAmt">$0.00</span><span>Total</span><span id="total">$0.00</span><span>Each</span><b id="each">$0.00</b></div></div>
<script>
const $=s=>document.querySelector(s);const f=n=>'$'+n.toFixed(2);
function calc(){${calc}}
document.querySelectorAll('input').forEach(i=>i.addEventListener('input',calc));
document.querySelectorAll('[data-t]').forEach(b=>b.addEventListener('click',()=>{$('#tip').value=b.dataset.t;calc()}));
calc();
</script></body></html>`;

const BUGGY = body(
  "const bill=+$('#bill').value||0,tip=+$('#tip').value||0,people=+$('#people').value;const t=bill*tip/100;$('#tipAmt').textContent=f(t);$('#total').textContent=f(bill+t);$('#each').textContent=f((bill+t)/people);"
);
const FIXED = body(
  "const bill=Math.max(0,+$('#bill').value||0),tip=Math.max(0,+$('#tip').value||0),people=Math.max(1,Math.floor(+$('#people').value||1));const t=bill*tip/100;$('#tipAmt').textContent=f(t);$('#total').textContent=f(bill+t);$('#each').textContent=f((bill+t)/people);"
);

const MODELS = {
  plan: "glm-5p3",
  build: "kimi-k3p1-pro-ultrafast",
  fix: "kimi-k3p1-pro-ultrafast",
  change: "kimi-k3p1-pro-ultrafast",
};

export async function mockReply({ messages, step, model }) {
  const last = messages[messages.length - 1]?.content || "";
  let content;
  let wait = 700;
  if (step === "plan") {
    content = "```json\n" + JSON.stringify(PLAN, null, 2) + "\n```";
    wait = 1100;
  } else if (step === "build") {
    content = "```html\n" + BUGGY + "\n```";
    wait = 1400;
  } else if (step === "fix") {
    content = "Guarded people against 0 and empty input.\n```html\n" + FIXED + "\n```";
  } else {
    // "change": apply a visible tweak so the refine step shows something.
    const dark = FIXED.replace("background:#0f1115;color:#eef;display:grid", "background:#13201a;color:#eef;display:grid").replace("color:#ffb86b", "color:#6bffb0");
    content = "```json\n" + JSON.stringify({ checks: [] }) + "\n```\n```html\n" + dark + "\n```";
    void last;
  }
  await sleep(wait);
  const completion = Math.round(content.length / 3.6);
  return {
    content,
    servedModel: model && model !== "auto" ? model : MODELS[step] || "glm-5p3",
    usage: { prompt_tokens: Math.round(JSON.stringify(messages).length / 3.8), completion_tokens: completion },
  };
}
