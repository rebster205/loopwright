// Pure helpers shared by the UI and the unit tests.

export const HARNESS = `<script>(function(){var errs=[];window.addEventListener('error',function(e){errs.push(String(e.message||e))});window.addEventListener('unhandledrejection',function(e){errs.push('Unhandled: '+String(e.reason&&e.reason.message||e.reason))});var ce=console.error;console.error=function(){errs.push([].map.call(arguments,String).join(' '));ce.apply(console,arguments)};window.alert=window.confirm=window.prompt=function(){return null};
window.addEventListener('message',async function(ev){var d=ev.data||{};if(d.type!=='lw-run')return;var out=[];for(var i=0;i<d.checks.length;i++){var c=d.checks[i],r={name:c.name,pass:false,why:''};try{var v=(0,eval)(c.js);if(v&&typeof v.then==='function'){v=await Promise.race([v,new Promise(function(_,j){setTimeout(function(){j(new Error('timed out after 3s'))},3000)})])}r.pass=v===true||(!!v&&v!==false);if(!r.pass)r.why='returned '+JSON.stringify(v)}catch(e){r.why=String(e&&e.message||e)}out.push(r)}parent.postMessage({type:'lw-result',results:out,errors:errs.slice(0,8)},'*')});
window.addEventListener('load',function(){setTimeout(function(){parent.postMessage({type:'lw-ready'},'*')},60)});})();<\/script>`;

export function withHarness(html) {
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (m) => m + HARNESS);
  return HARNESS + html;
}

export function fenced(text, lang) {
  const re = new RegExp("```" + lang + "\\s*\\n([\\s\\S]*?)```", "i");
  const m = text.match(re);
  if (m) return m[1].trim();
  if (lang === "json") {
    const a = text.indexOf("{"), b = text.lastIndexOf("}");
    if (a >= 0 && b > a) return text.slice(a, b + 1);
  }
  if (lang === "html") {
    const a = text.search(/<!doctype html|<html/i);
    if (a >= 0) return text.slice(a).replace(/```[\s\S]*$/, "").trim();
  }
  return null;
}

export function parseJsonLoose(text) {
  if (text == null) throw new SyntaxError("no JSON to parse");
  const s = String(text).replace(/^\uFEFF/, "");
  let noComments = "";
  let inStr = false, esc = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i], n = s[i + 1];
    if (inStr) {
      noComments += c;
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { inStr = true; noComments += c; continue; }
    if (c === "/" && n === "/") {
      while (i < s.length && s[i] !== "\n") i++;
      if (i < s.length) noComments += "\n";
      continue;
    }
    if (c === "/" && n === "*") {
      i += 2;
      while (i < s.length && !(s[i] === "*" && s[i + 1] === "/")) i++;
      i++;
      continue;
    }
    noComments += c;
  }
  let out = "";
  inStr = false; esc = false;
  for (let i = 0; i < noComments.length; i++) {
    const c = noComments[i];
    if (inStr) {
      out += c;
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { inStr = true; out += c; continue; }
    if (c === ",") {
      let j = i + 1;
      while (j < noComments.length && /\s/.test(noComments[j])) j++;
      if (noComments[j] === "}" || noComments[j] === "]") continue;
    }
    out += c;
  }
  return JSON.parse(out);
}

export function shortModel(m) {
  return String(m || "").replace(/^accounts\/fireworks\/(models|routers)\//, "");
}

