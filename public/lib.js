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

export function shortModel(m) {
  return String(m || "").replace(/^accounts\/fireworks\/(models|routers)\//, "");
}

