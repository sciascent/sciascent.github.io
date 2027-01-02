/* update.js, in Main: is there a newer SciAscent? Once a day it reads one small file of the website, version.json, which
   tools/release.sh writes. Nothing is sent but the question. Settings, Privacy has a switch for it, and offline mode stops it too.
   The iPhone app finds its own new versions (web/web.js), so this is for the phone app and the computers:
     a phone       gets the file, checks it against the fingerprint in version.json, and hands it to Android, which asks
                   (android/.../Updater.java). Android takes it only if it carries the key of the app that is there
     a computer    opens the download in the browser. The program starts nothing by itself: one that fetches and runs installers is
                   what antivirus programs look for (BUILD.md) */
const Update=(()=>{
  const phone=window.SuitesPhone, desk=window.SuitesDesktop, where=phone&&phone.update?"phone":desk&&/^(?:win32|darwin)$/.test(desk.platform)?"desk":"";
  const MINE=where==="desk"&&desk.version||"__VERSION__", APP=where==="desk"?desk.platform==="win32"?"SciAscent-Setup.exe":desk.arch==="arm64"?"SciAscent.dmg":"SciAscent-Intel.dmg":"SciAscent.apk", FILE="https://sciascent.github.io/version.json", KEY="suite.update", DAY_=864e5;
  const GET="https://github.com/sciascent/sciascent.github.io/releases/latest/download/";
  const num=v=>/^\d+(\.\d+){1,3}$/.test(String(v))?String(v).split(".").map(Number):null;
  const newer=(a,b)=>{const x=num(a), y=num(b); if(!x||!y) return false; for(let i=0;i<4;i++){const d=(x[i]||0)-(y[i]||0); if(d) return d>0} return false};
  const read=()=>obj(LS.json(KEY,{})), keep=p=>{try{LS.set(KEY,JSON.stringify({...read(),...p}))}catch(_){/* asks again next time */}};
  const may=()=>!!where&&(!window.SuitePrivacy||SuitePrivacy.allowed("updates"));
  const found=()=>{const s=read(); return newer(s.v,MINE)?s:null};
  let busy=null, sent=false;
  /* "new", "same", "off" or "fail" */
  function check(){
    if(!may()) return Promise.resolve("off");
    return busy||(busy=(async()=>{
      try{
        const r=await fetch(FILE,{cache:"no-store",signal:AbortSignal.timeout(15000)}); if(!r.ok) return "fail"; const a=obj(obj(obj(await r.json()).files)[APP]), v=String(a.version), s=read(); if(!num(v)) return "fail";          /* each app has its own version: one that did not change is not offered */
        keep({at:Date.now(),v,sha:/^[0-9a-f]{64}$/.test(a.sha256)?a.sha256:"",bytes:+a.bytes||0,...(s.v===v?{}:{later:0})});
        return newer(v,MINE)?"new":"same";
      }catch(_){return "fail"}finally{busy=null}
    })());
  }
  async function daily(){if(may()&&!document.hidden&&navigator.onLine!==false&&Date.now()-(+read().at||0)>DAY_*.8&&await check()==="new"&&D) renderChrome()}
  function banner(){
    const s=where&&found(); if(!s||s.skip===s.v||(+s.later||0)>Date.now()) return "";
    if(sent) return `<div class="warnbox" data-update><div class="grow"><b>The download is in your browser.</b> ${desk.platform==="darwin"?"When it is there, quit SciAscent, open the file and drag SciAscent to Applications, in the place of the old one.":"When it is there, close SciAscent and open the file."} Your data stays.</div><div class="btnrow"><button class="btn ghost" data-op="up-later">Close</button></div></div>`;
    return `<div class="warnbox" data-update><div class="grow"><b>SciAscent ${esc(s.v)} is out.</b> You have ${esc(MINE)}. Your data stays as it is.</div><div class="btnrow"><button class="btn primary" data-op="up-go">Update</button><button class="btn ghost" data-op="up-later">Later</button><button class="btn ghost" data-op="up-skip">Skip this one</button></div></div>`;
  }
  const outside=u=>{const a=document.createElement("a");a.href=u;a.target="_blank";a.rel="noopener noreferrer";document.body.append(a);a.click();a.remove()};
  async function go(){
    const s=found(); if(!s) return;
    if(where==="desk"){outside(GET+APP); sent=true; renderChrome(); return}
    openSheet(`<h2 id="dlgTitle">SciAscent ${esc(s.v)}</h2><p class="note" id="upSay">Getting the new version…</p><div class="im-read"><i id="upBar" style="width:2%"></i></div>
      <div class="sbar"><button type="button" class="btn ghost" data-close>Close</button><button type="button" class="btn" id="upOut" hidden>Use the browser instead</button></div>`);
    $("#upOut").addEventListener("click",()=>{outside(GET+APP);dlg.close()});
    const tell=(t,bad)=>{const p=$("#upSay"); if(!p) return; p.textContent=t; $("#upOut").hidden=!bad; if(bad) $("#upBar").parentNode.style.visibility="hidden"};
    if(!s.sha){tell("This version can only be had from the browser.",true);return}
    try{if(window.SuiteStore) await SuiteStore.settled(); sweep(false,true)}catch(_){/* the data stays where it is anyway */}
    try{phone.update(s.v,s.sha,String(s.bytes))}catch(_){tell("It could not be started here.",true);return}
    const t=setInterval(()=>{
      if(!$("#upSay")||!dlg.open){clearInterval(t);return}
      let x={}; try{x=JSON.parse(phone.updating())}catch(_){/* once more */}
      if(x.state==="loading") $("#upBar").style.width=Math.max(2,Math.min(99,x.part*100)).toFixed(0)+"%";
      else if(x.state==="asking"){$("#upBar").style.width="100%";tell("Android asks whether to install it. SciAscent then closes; open it again as usual.")}
      else if(x.state==="failed"){clearInterval(t);tell(x.why||"It did not work.",true)}
    },400);
  }
  return {where,check,daily,banner,go,found,newer,MINE,
    later(){if(sent){sent=false;keep({later:Date.now()+DAY_})}else keep({later:Date.now()+3*DAY_}); renderChrome()}, skip(){const s=found(); if(s) keep({skip:s.v}); renderChrome(); toast("You will hear of the next one")}};
})();
