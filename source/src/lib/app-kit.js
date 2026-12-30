/* app-kit.js: helpers shared by the version 2 apps (inlined by build.py). Everything stays in
   this browser's local storage; network helpers go through suite-theme.js, which applies the
   privacy switches and logs each request on this device. */
const $=(s,r)=>(r||document).querySelector(s), $$=(s,r)=>[...(r||document).querySelectorAll(s)];
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const esc=s=>String(s??"").replace(/[&<>"']/g,m=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[m]));
/* numbers typed with a decimal comma (1,5) or spaces (10 000) count too; empty gives null */
function num(v){
  if(v==null) return null;
  let s=String(v).trim().replace(/\s+/g,"").replace(/[−–]/g,"-").replace(/×10\^?/i,"e");
  if(!s) return null;
  if(/^-?\d+,\d+(e[-+]?\d+)?$/i.test(s)) s=s.replace(",",".");
  else s=s.replace(/,/g,"");
  const n=Number(s); return isFinite(n)?n:null;
}
const arr=v=>Array.isArray(v)?v:[];
const obj=v=>v&&typeof v==="object"&&!Array.isArray(v)?v:{};
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const localDate=ms=>{const d=new Date(ms);d.setMinutes(d.getMinutes()-d.getTimezoneOffset());return d.toISOString().slice(0,10)};
const todayStr=()=>localDate(Date.now());
const stamp=todayStr;
const DAY=864e5;
const fmtDate=(d,opt)=>{if(!d)return "";const t=typeof d==="number"?new Date(d):new Date(String(d).length===10?d+"T12:00":d);return isNaN(t)?"":t.toLocaleDateString("en-GB",opt||{day:"numeric",month:"short",year:"numeric"})};
const fmtTime=ms=>new Date(ms).toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit"});
const daysUntil=d=>{if(!d)return null;const t=new Date(d+"T12:00").getTime(),n=new Date(todayStr()+"T12:00").getTime();return Math.round((t-n)/DAY)};
function fmtDur(sec,showSec){
  sec=Math.max(0,Math.round(sec));const h=Math.floor(sec/3600),m=Math.floor(sec%3600/60),s=sec%60;
  if(h) return `${h}:${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`;
  return `${m}:${String(s).padStart(2,"0")}`;
}
/* significant figures without trailing noise; switches to ×10ⁿ for very large or small values */
function fmtNum(x,sig){
  if(x==null||!isFinite(x)) return "–";
  sig=sig||4;
  if(x===0) return "0";
  const a=Math.abs(x);
  if(a>=1e6||a<1e-3){const e=Math.floor(Math.log10(a));const m=x/Math.pow(10,e);return `${+m.toPrecision(sig)}×10${sup(e)}`}
  return String(+x.toPrecision(sig));
}
const SUPS={"-":"⁻","0":"⁰","1":"¹","2":"²","3":"³","4":"⁴","5":"⁵","6":"⁶","7":"⁷","8":"⁸","9":"⁹"};
const sup=n=>String(n).split("").map(c=>SUPS[c]||c).join("");
/* plain-text number for copying (no superscripts) */
const plainNum=(x,sig)=>x==null||!isFinite(x)?"":String(+x.toPrecision(sig||6));
let _tt=null;
function toast(t){const el=$("#toast");if(!el)return;el.textContent=t;el.classList.add("show");clearTimeout(_tt);_tt=setTimeout(()=>el.classList.remove("show"),2600)}
async function copyText(t,msg){
  try{await navigator.clipboard.writeText(t);toast(msg||"Copied")}
  catch(_){const a=document.createElement("textarea");a.value=t;document.body.appendChild(a);a.select();
    try{document.execCommand("copy");toast(msg||"Copied")}catch(__){toast("Copy not available")}a.remove()}
}
function storageWorks(){try{const k="__probe"+Math.random();localStorage.setItem(k,"1");localStorage.removeItem(k);return true}catch(_){return false}}
function saveFile(filename,data,type){
  try{
    const ext=(filename.split(".").pop()||"").toLowerCase();
    type=type||{json:"application/json",csv:"text/csv",tsv:"text/tab-separated-values",md:"text/markdown",py:"text/x-python",sh:"text/x-shellscript",png:"image/png",svg:"image/svg+xml",txt:"text/plain",fasta:"text/plain",ics:"text/calendar"}[ext]||"text/plain";
    const blob=data instanceof Blob?data:new Blob([data],{type:type+(/^text|json|svg/.test(type)?";charset=utf-8":"")});
    const url=URL.createObjectURL(blob);
    const a=document.createElement("a");a.href=url;a.download=filename;a.style.display="none";
    document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),10000);
    toast("Saved to Downloads");if(/\.json$/i.test(filename)&&window.__markBackup)window.__markBackup();
  }catch(_){toast("Couldn't save the file")}
}
function setupMenu(){
  const menu=$("#menu"),btn=$("#moreBtn");
  if(menu&&btn){
    const close=()=>{menu.classList.remove("open");btn.setAttribute("aria-expanded","false")};
    btn.addEventListener("click",e=>{e.stopPropagation();btn.setAttribute("aria-expanded",menu.classList.toggle("open"))});
    document.addEventListener("click",e=>{if(!e.target.closest("#menu"))close()});
    menu.addEventListener("click",close);
    document.addEventListener("keydown",e=>{if(e.key==="Escape")close()});
  }
  document.addEventListener("click",e=>{const b=e.target.closest("[data-close]");if(b){const d=b.closest("dialog");if(d)d.close()}});
  $$("dialog").forEach(d=>d.addEventListener("click",e=>{if(e.target===d)d.close()}));
}
/* one JSON document per app in localStorage (lib/store.js lets it grow beyond the 5 MB of browsers); errors are reported, never silent */
const STRING_LISTS=["fav","recent","tags"];
const str=v=>v==null?"":typeof v==="string"?v:String(v);
function makeStore(key,defaults){
  const S={key,data:null,ok:storageWorks()};
  const fresh=()=>JSON.parse(JSON.stringify(defaults));
  S.data=SuiteData.load(key);
  if(!S.data||typeof S.data!=="object"||Array.isArray(S.data)) S.data=fresh();
  for(const k in defaults){
    if(Array.isArray(defaults[k])) S.data[k]=Array.isArray(S.data[k])?S.data[k].filter(STRING_LISTS.includes(k)?(x=>typeof x==="string"):(x=>x&&typeof x==="object"&&!Array.isArray(x))):[];
    else if(!(k in S.data)||typeof S.data[k]!==typeof defaults[k]) S.data[k]=JSON.parse(JSON.stringify(defaults[k]));
  }
  S.save=()=>{try{SuiteData.save(key,S.data);return true}catch(e){toast(/quota/i.test(String(e&&e.name||e))?"No room left on this device: free some space, then save again":"Couldn't save: storage is blocked here");return false}};
  S.reload=()=>{const d=SuiteData.load(key);if(d)S.data=d};
  S.status=()=>S.ok?"Saved on this device.":"Storage is blocked here, so changes are lost when you close this page.";
  return S;
}
/* ---- network: through suite-theme.js (privacy switches and log) ---- */
const MAILTO=()=>{try{return localStorage.getItem("net.mailto")||""}catch(_){return ""}};
function withMail(url){const m=MAILTO();return m&&/api\.(crossref|openalex)\.org/.test(url)?url+(url.includes("?")?"&":"?")+"mailto="+encodeURIComponent(m):url}
async function getJSON(url,opts){
  const c=new AbortController(); const t=setTimeout(()=>c.abort(),20000);
  try{
    const r=await fetch(withMail(url),{signal:c.signal,headers:{Accept:"application/json"},...(opts||{})});
    if(!r.ok) throw {code:r.status,message:"HTTP "+r.status};
    return await r.json();
  }catch(e){
    if(e&&e.blocked) throw {code:"blocked",message:e.message};
    if(e&&e.name==="AbortError") throw {code:"timeout",message:"The request timed out"};
    if(e&&e.code) throw e;
    throw {code:"offline",message:"No connection, or the service refused the request"};
  }finally{clearTimeout(t)}
}
async function getText(url){
  const c=new AbortController(); const t=setTimeout(()=>c.abort(),30000);
  try{
    const r=await fetch(url,{signal:c.signal});
    if(!r.ok) throw {code:r.status,message:"HTTP "+r.status};
    return await r.text();
  }catch(e){
    if(e&&e.blocked) throw {code:"blocked",message:e.message};
    if(e&&e.name==="AbortError") throw {code:"timeout",message:"The request timed out"};
    if(e&&e.code) throw e;
    throw {code:"offline",message:"No connection, or the service refused the request"};
  }finally{clearTimeout(t)}
}
const netErr=e=>e&&e.code==="blocked"?e.message:e&&e.code==="offline"?"No connection. Check you are online and try again.":e&&e.code==="timeout"?"The service did not answer in time.":e&&e.code===404?"Not found.":"Request failed ("+((e&&e.message)||"unknown")+").";
const allowed=svc=>!window.SuitePrivacy||window.SuitePrivacy.allowed(svc);
/* "comp", "exp" or "hybrid", by the apps that are switched on */
const profile=()=>window.SuiteApps?window.SuiteApps.side():"hybrid";
/* ---- CSV / TSV ---- */
function parseTable(text){
  text=String(text||"").replace(/\r\n?/g,"\n").replace(/\n+$/,"");
  if(!text) return [];
  const first=text.split("\n")[0];
  const sep=first.includes("\t")?"\t":(first.split(";").length>first.split(",").length?";":",");
  const rows=[];let row=[],cell="",q=false;
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(q){if(ch==='"'){if(text[i+1]==='"'){cell+='"';i++}else q=false}else cell+=ch;continue}
    if(ch==='"'&&cell===""){q=true;continue}
    if(ch===sep){row.push(cell);cell="";continue}
    if(ch==="\n"){row.push(cell);rows.push(row);row=[];cell="";continue}
    cell+=ch;
  }
  row.push(cell);rows.push(row);
  return rows.map(r=>r.map(c=>c.trim()));
}
const csvCell=v=>{const s=String(v??"");return /[",\n;]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s};
const toCSV=rows=>rows.map(r=>r.map(csvCell).join(",")).join("\n")+"\n";
/* ---- a short beep (timers), no files needed ---- */
let _ac=null;
function beep(times){
  try{
    _ac=_ac||new (window.AudioContext||window.webkitAudioContext)();
    const n=times||3;
    for(let i=0;i<n;i++){
      const o=_ac.createOscillator(),g=_ac.createGain(),t0=_ac.currentTime+i*.32;
      o.type="sine";o.frequency.value=i%2?1320:880;g.gain.setValueAtTime(0.0001,t0);g.gain.exponentialRampToValueAtTime(.35,t0+.02);g.gain.exponentialRampToValueAtTime(.0001,t0+.24);
      o.connect(g).connect(_ac.destination);o.start(t0);o.stop(t0+.26);
    }
  }catch(_){}
  try{navigator.vibrate&&navigator.vibrate([200,100,200,100,400])}catch(_){}
}
/* ---- reminder bar: suggests an export when nothing was backed up for a week ---- */
function backupReminder(id,key){
  const LK=id+".lastBackup", SK=id+".backupSnooze", WEEK=7*DAY;
  const get=k=>{try{return +localStorage.getItem(k)||0}catch(_){return 0}};
  const set=(k,v)=>{try{localStorage.setItem(k,String(v))}catch(_){}};
  function hasData(){
    try{const v=JSON.parse(localStorage.getItem(key)||"null");if(!v)return false;
      if(Array.isArray(v))return v.length>0;
      return Object.values(v).some(x=>Array.isArray(x)&&x.length>0)}catch(_){return false}
  }
  const bar=document.createElement("div");
  bar.className="bk hidden"; bar.setAttribute("role","status");
  bar.innerHTML='<div class="bkt"><b></b><span>A copy goes to your Downloads folder.</span></div><button class="bkno" type="button">Later</button><button class="bkgo" type="button">Back up now</button>';
  const wrap=document.querySelector(".wrap"), head=wrap&&wrap.querySelector(":scope > header");
  if(head) head.insertAdjacentElement("afterend",bar); else if(wrap) wrap.prepend(bar);
  function check(){
    const now=Date.now(), last=get(LK), data=hasData();
    if(!last&&data&&!get(id+".firstData")) set(id+".firstData",now);
    const ref=last||get(id+".firstData")||now;
    const due=data&&now-ref>WEEK&&now>get(SK);
    bar.classList.toggle("hidden",!due);
    if(due){const days=last?Math.floor((now-last)/DAY):0;bar.querySelector("b").textContent=last?`Last backup ${days} days ago`:"Not backed up yet"}
  }
  window.__markBackup=()=>{set(LK,Date.now());set(SK,0);check()};
  bar.querySelector(".bkgo").addEventListener("click",()=>{const b=document.getElementById("exportBtn");if(b)b.click()});
  bar.querySelector(".bkno").addEventListener("click",()=>{set(SK,Date.now()+DAY);check()});
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)check()});
  window.addEventListener("storage",check);
  setTimeout(check,300); setInterval(check,36e5);
}
/* ---- write into the research log (same entry shape as the log app and Main) ---- */
function addToLog(text,kind,proj){
  try{
    const k="researchlog.v1";let d=null;try{d=JSON.parse(localStorage.getItem(k)||"null")}catch(_){d=null}
    if(!d||typeof d!=="object") d={entries:[]};
    if(!Array.isArray(d.entries)) d.entries=[];
    const now=Date.now();
    d.entries.push({id:uid(),added:now,text:String(text).trim(),kind:kind||"note",proj:(proj||(window.SuiteLink&&SuiteLink.focus())||"").trim(),date:todayStr(),pin:false,updated:now});
    localStorage.setItem(k,JSON.stringify(d));
    return true;
  }catch(_){return false}
}
/* ---- small SVG charts (scatter with error bars, curves, bars) ----
   spec: {w,h,x:{min,max,log,label},y:{min,max,label},series:[{type:"pts"|"line"|"bars",data:[[x,y,err?]],color,dash}]} */
function niceTicks(min,max,n){
  if(!(max>min)){max=min+1}
  const span=max-min, step0=span/(n||5), mag=Math.pow(10,Math.floor(Math.log10(step0))), r=step0/mag;
  const step=(r>=5?10:r>=2?5:r>=1?2:1)*mag;
  const t=[];for(let v=Math.ceil(min/step)*step;v<=max+step*1e-9;v+=step)t.push(+v.toPrecision(12));
  return t;
}
function svgChart(spec){
  const W=spec.w||640,H=spec.h||380,m={l:spec.ml||(spec.print?64:74),r:16,t:16,b:spec.print?50:56};
  const P=spec.print, gr=P?' stroke="#e2e2e2" stroke-width="1"':' class="gr"', ax=P?' stroke="#222" stroke-width="1.2"':' class="ax"';
  const tx=P?' fill="#333" font-size="12"':'', lab=P?' fill="#111" font-size="14"':' style="font-size:16px;fill:var(--ink)"';
  const xs=spec.x,ys=spec.y,lx=!!xs.log;
  const X=v=>{const a=lx?Math.log10(xs.min):xs.min,b=lx?Math.log10(xs.max):xs.max;const t=((lx?Math.log10(v):v)-a)/(b-a);return m.l+t*(W-m.l-m.r)};
  const Y=v=>m.t+(1-(v-ys.min)/(ys.max-ys.min))*(H-m.t-m.b);
  const cid="pc"+Math.random().toString(36).slice(2,7);
  let g=`<svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(spec.title||"chart")}">`;
  if(P) g+=`<rect width="${W}" height="${H}" fill="#fff"/>`;
  const yt=niceTicks(ys.min,ys.max,5);
  for(const v of yt){const y=Y(v);g+=`<line${gr} x1="${m.l}" x2="${W-m.r}" y1="${y}" y2="${y}"/><text${tx} x="${m.l-8}" y="${y+4}" text-anchor="end">${esc(fmtNum(v,3))}</text>`}
  let xt;
  if(lx){xt=[];for(let e=Math.floor(Math.log10(xs.min));e<=Math.ceil(Math.log10(xs.max));e++){const v=Math.pow(10,e);if(v>=xs.min*0.999&&v<=xs.max*1.001)xt.push(v)}}
  else xt=niceTicks(xs.min,xs.max,6);
  for(const v of xt){const x=X(v);g+=`<line${gr} x1="${x}" x2="${x}" y1="${m.t}" y2="${H-m.b}"/><text${tx} x="${x}" y="${H-m.b+16}" text-anchor="middle">${esc(lx?"10"+sup(Math.round(Math.log10(v))):fmtNum(v,3))}</text>`}
  g+=`<line${ax} x1="${m.l}" x2="${W-m.r}" y1="${H-m.b}" y2="${H-m.b}"/><line${ax} x1="${m.l}" x2="${m.l}" y1="${m.t}" y2="${H-m.b}"/>`;
  g+=`<text${lab} x="${(m.l+W-m.r)/2}" y="${H-10}" text-anchor="middle">${esc(xs.label||"")}</text>`;
  g+=`<text${lab} transform="translate(16 ${(m.t+H-m.b)/2}) rotate(-90)" text-anchor="middle">${esc(ys.label||"")}</text>`;
  g+=`<clipPath id="${cid}"><rect x="${m.l}" y="${m.t}" width="${W-m.l-m.r}" height="${H-m.t-m.b}"/></clipPath><g clip-path="url(#${cid})">`;
  if(spec.zero&&ys.min<0&&ys.max>0) g+=`<line x1="${m.l}" x2="${W-m.r}" y1="${Y(0)}" y2="${Y(0)}" stroke="${P?"#999":"var(--edge)"}" stroke-dasharray="4 4"/>`;
  for(const s of spec.series){
    const col=P?(s.pcolor||"#1f77b4"):(s.color||"var(--accent)");
    if(s.type==="line"){
      const pts=s.data.filter(p=>isFinite(p[0])&&isFinite(p[1])&&(!lx||p[0]>0)).map(p=>`${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`);
      if(pts.length) g+=`<polyline points="${pts.join(" ")}" fill="none" stroke="${col}" stroke-width="${s.width||2.2}" ${s.dash?`stroke-dasharray="${s.dash}"`:""} stroke-linejoin="round"/>`;
    }else if(s.type==="bars"){
      const bw=s.bw||((W-m.l-m.r)/Math.max(1,s.data.length)*.7);
      for(const p of s.data){const x=X(p[0]),y=Y(Math.max(p[1],ys.min)),y0=Y(Math.max(0,ys.min));g+=`<rect x="${x-bw/2}" y="${Math.min(y,y0)}" width="${bw}" height="${Math.abs(y0-y)}" fill="${col}" opacity=".85" rx="2"/>`}
    }else{
      for(const p of s.data){if(!isFinite(p[0])||!isFinite(p[1])||(lx&&p[0]<=0))continue;const x=X(p[0]),y=Y(p[1]);
        if(p[2]>0) g+=`<line x1="${x}" x2="${x}" y1="${Y(p[1]-p[2])}" y2="${Y(p[1]+p[2])}" stroke="${col}" stroke-width="1.4"/><line x1="${x-4}" x2="${x+4}" y1="${Y(p[1]-p[2])}" y2="${Y(p[1]-p[2])}" stroke="${col}" stroke-width="1.4"/><line x1="${x-4}" x2="${x+4}" y1="${Y(p[1]+p[2])}" y2="${Y(p[1]+p[2])}" stroke="${col}" stroke-width="1.4"/>`;
        g+=`<circle cx="${x}" cy="${y}" r="${s.r||4.2}" fill="${s.hollow?"none":col}" stroke="${col}" stroke-width="1.6"${s.hollow?"":` fill-opacity="${s.op||.9}"`}/>`}
    }
  }
  return g+"</g></svg>";
}
/* render an SVG chart to a PNG at a given dpi (for a figure width in inches), with solid colours */
async function svgToPng(svgEl,widthIn,dpi,bg){
  const css=getComputedStyle(document.documentElement);
  let src=typeof svgEl==="string"?svgEl:new XMLSerializer().serializeToString(svgEl);
  src=src.replace(/var\(--([a-z0-9-]+)\)/gi,(m,v)=>css.getPropertyValue("--"+v).trim()||"#888");
  src=src.replace('<svg ','<svg font-family="Arial, Helvetica, sans-serif" ');
  const vm=/viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(src), vw=vm?+vm[1]:640, vh=vm?+vm[2]:380, px=Math.round(widthIn*dpi), py=Math.round(px*vh/vw);
  const img=new Image(); img.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(src);
  await img.decode();
  const c=document.createElement("canvas");c.width=px;c.height=py;const x=c.getContext("2d");
  x.fillStyle=bg||"#ffffff";x.fillRect(0,0,px,py);x.drawImage(img,0,0,px,py);
  return await new Promise(r=>c.toBlob(r,"image/png"));
}
