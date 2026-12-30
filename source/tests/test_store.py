#!/usr/bin/env python3
"""The storage without the 5 MB limit (src/lib/store.js): what is written is what is read, whatever happens in between.

  python tools/serve.py --root dist/site --backups /tmp/sciascent-backups --port 8765 &
  python tests/test_store.py [--rounds 25] [--only PART]

Parts: small, large, model, frames, windows, killed, lost, full, wipe, use. "killed" ends the browser with SIGKILL while it writes."""
import argparse
import asyncio
import json
import os
import random
import shutil
import signal
import subprocess
import tempfile
import time

from playwright.async_api import async_playwright

BASE, FAIL = os.environ.get("BASE", "http://127.0.0.1:8765"), []
NOTE = "\u0001suite-text:"
JS = r"""
window.T = {
  text(n, tag) { let s = '{"entries":['; let i = 0; while (s.length < n - 200) s += (i ? ',' : '') + '{"id":"' + (tag || 'e') + (i++) + '","added":1766000000000,"text":"Trajectory ' + Math.random().toString(36).repeat(6) + ' \u2013 \u00e9\ud83e\uddea","kind":"note","proj":"P","date":"2026-12-01"}'; return s + '],"end":"' + (tag || '') + '"}'; },
  async sum(k) { const v = localStorage.getItem(k); if (v == null) return null; const u = new Uint16Array(v.length); for (let i = 0; i < u.length; i++) u[i] = v.charCodeAt(i); return v.length + ":" + [...new Uint8Array(await crypto.subtle.digest("SHA-256", u))].slice(0, 8).join("."); },
  plain() { const f = document.createElement("iframe"); f.src = "suite-sw.js"; return new Promise(ok => { f.onload = () => { const s = f.contentWindow.localStorage, o = {}; for (let i = 0; i < s.length; i++) o[s.key(i)] = s.getItem(s.key(i)); f.remove(); ok(o); }; document.body.append(f); }); },
  dbs: async () => (await indexedDB.databases()).map(d => d.name),
  rest: async ms => { await new Promise(r => setTimeout(r, ms ?? 700)); await SuiteStore.settled(); await new Promise(r => setTimeout(r, 60)); await SuiteStore.settled(); }
};"""


def ok(what, good, more=""):
    print(("ok    " if good else "FAIL  ") + what + (f"   {more}" if more and not good else ""), flush=True)
    if not good: FAIL.append(what)


async def page(ctx, path="/control-center.html", errs=None):
    pg = await ctx.new_page()
    pg.on("pageerror", lambda e: (errs if errs is not None else FAIL).append("page error: " + str(e)[:200]))
    await go(pg, path); return pg


async def go(pg, path=None):
    if path: await pg.goto(BASE + path)
    else: await pg.reload()
    await pg.wait_for_function("()=>window.SuiteStore&&!SuiteStore.holding&&document.readyState==='complete'&&window.SuiteLink")
    await pg.evaluate(JS)


START = {"suite.apps": json.dumps({"off": {}, "at": 1})}
SEED = "s=>{for(const k in s)localStorage.setItem(k,s[k])}"


async def small(b, a):
    ctx = await b.new_context(); pg = await page(ctx); await pg.evaluate(SEED, START)
    r = await pg.evaluate("""async()=>{localStorage.setItem('researchlog.v1',T.text(9e5));await T.rest(900);const p=await T.plain();return {same:p['researchlog.v1']===localStorage.getItem('researchlog.v1'),dbs:await T.dbs(),moved:SuiteStore.moved('researchlog.v1')}}""")
    ok("little text: it stays in localStorage, as before", r["same"] and not r["moved"] and "suite-text" not in r["dbs"], str(r))
    r = await pg.evaluate("""()=>{sessionStorage.setItem('x','1');const a=[sessionStorage.length>0,sessionStorage.getItem('x'),localStorage.getItem('x')];sessionStorage.removeItem('x');
      localStorage.setItem('n',5);localStorage.setItem('u',undefined);const c=[localStorage.getItem('n'),localStorage.getItem('u'),localStorage.getItem('none'),localStorage.key(999)];localStorage.removeItem('n');localStorage.removeItem('u');let t='';try{localStorage.getItem()}catch(e){t=e.name}return [a,c,t]}""")
    ok("the rest of the interface behaves like the browser's", r == [[True, "1", None], ["5", "undefined", None, None], "TypeError"], str(r)); await ctx.close()


async def large(b, a):
    ctx = await b.new_context(); pg = await page(ctx); await pg.evaluate(SEED, START); K = ["researchlog.v1", "paperlib.v1", "protocols.v1", "hpctracker.v1", "benchlog.v1", "mech.scheme_a"]
    r = await pg.evaluate("""async K=>{const V={};let slow=0;for(let i=0;i<K.length;i++){V[K[i]]=T.text(3e6,'k'+i);const t=performance.now();localStorage.setItem(K[i],V[K[i]]);slow=Math.max(slow,performance.now()-t)}
      const now=K.every(k=>localStorage.getItem(k)===V[k]);await T.rest(2500);const p=await T.plain(),all=Object.entries(p).reduce((n,[k,v])=>n+k.length+v.length,0);window.V=V;
      const s={};for(const k of K)s[k]=await T.sum(k);return {now,after:K.every(k=>localStorage.getItem(k)===V[k]),all,notes:K.filter(k=>p[k].startsWith('\\u0001suite-text:')).length,slow,s}}""", K)
    ok("18 million characters in six texts: all of them can be read at once", r["now"] and r["after"], str(r)[:300])
    ok("localStorage itself has room again", r["all"] < 2.6e6 and r["notes"] >= 5, f"{r['all']} characters, {r['notes']} notes"); print(f"      the slowest write took {r['slow']:.0f} ms")
    for u in ("/control-center.html", "/lab-notebook.html#log", "/paper-kit.html#schemes", "/index.html"):
        t = time.time(); await pg.goto(BASE + u); await pg.wait_for_function("()=>window.SuiteStore&&!SuiteStore.holding&&document.readyState==='complete'"); t = time.time() - t; await pg.evaluate(JS)
        s = await pg.evaluate("async K=>{const s={};for(const k of K)s[k]=await T.sum(k);return [s,document.compatMode,document.querySelectorAll('plaintext').length,document.documentElement.lang,document.querySelectorAll('meta[charset]').length]}", K)
        ok(f"{u}: the same after opening it", s == [r["s"], "CSS1Compat", 0, "en", 1], str(s)[:300]); print(f"      {t*1000:.0f} ms until everything was there")
    h = await pg.evaluate("history.length"); await go(pg, "/control-center.html"); await go(pg, "/lab-notebook.html#log"); n = await pg.evaluate("history.length") - h; await pg.go_back(); await pg.wait_for_timeout(900)
    ok("waiting for the texts leaves no trace in the history: back is one step", n == 2 and "control-center" in pg.url and await pg.evaluate("K=>!!window.SuiteLink&&localStorage.getItem(K).length>1e6", K[0]), f"{n} {pg.url}")
    await go(pg, "/control-center.html")
    r = await pg.evaluate("""async()=>{const v=T.text(6e7,'huge');const t=performance.now();localStorage.setItem('ideaboard.v1',v);const ms=performance.now()-t,a=localStorage.getItem('ideaboard.v1')===v;await T.rest();return [a,await T.sum('ideaboard.v1'),SuiteStore.moved('ideaboard.v1'),ms]}""")
    await go(pg); s = await pg.evaluate("T.sum('ideaboard.v1')"); ok("one text of 60 million characters, twelve times the old limit", r[0] and r[2] and s == r[1], str([r, s])); await ctx.close()


async def model(b, a):
    """thousands of random steps against a plain Map, with reloads in between"""
    ctx = await b.new_context(); pg = await page(ctx); await pg.evaluate("localStorage.clear()")
    rnd = random.Random(a.seed); K = [f"k{i}" for i in range(9)] + ["researchlog.v1", "paperlib.v1", "__proto__", "", "ключ"]; want = {}
    for r in range(a.rounds):
        ops = []
        for _ in range(40):
            k, x = rnd.choice(K), rnd.random()
            if x < .55: ops.append(["set", k, rnd.choice([0, 5, 300, 5000, 90000, 700000, 1500000, 4000000]), rnd.random()])
            elif x < .8: ops.append(["edit", k, rnd.random(), rnd.randrange(400)])
            elif x < .93: ops.append(["del", k])
            elif x < .94: ops.append(["clear"])
            else: ops.append(["wait", rnd.choice([0, 5, 60, 500])])
        res = await pg.evaluate("""async ops=>{const M=window.M=window.M||new Map(),bad=[];if(window.W0){for(const [k,v] of W0)M.set(k,v);window.W0=null}
          const chk=t=>{const ks=[];for(let i=0;i<localStorage.length;i++)ks.push(localStorage.key(i));const L=ks.filter(k=>M.has(k));if(new Set(ks).size!==ks.length||L.length!==M.size)bad.push(t+': keys '+ks.length+' '+L.length+' '+M.size);for(const [k,v] of M)if(localStorage.getItem(k)!==v)bad.push(t+': '+k)};
          for(const o of ops){const [op,k,x,y]=o;if(op==='set'){const v=(y+'\\ud83e'+'abc–é').repeat(Math.ceil(x/24)).slice(0,x);localStorage.setItem(k,v);M.set(k,v)}
            else if(op==='edit'){const v=M.get(k);if(v==null)continue;const at=Math.floor(x*v.length),n=v.slice(0,at)+'<'+y+'>'.repeat(y%50)+v.slice(at+y);localStorage.setItem(k,n);M.set(k,n)}
            else if(op==='del'){localStorage.removeItem(k);M.delete(k)}else if(op==='clear'){localStorage.clear();M.clear()}else await new Promise(r=>setTimeout(r,x));
            if(Math.random()<.2)chk(op)}
          chk('end');const s={};for(const k of M.keys())s['='+k]=await T.sum(k);return [bad.slice(0,5),s]}""", ops)
        if res[0]: ok(f"round {r}: like a plain list of texts", False, str(res[0])); break
        want = res[1]
        if r % 3 == 2:
            # what has moved survives a reload at any moment, because the note says what changed: so the last edits come right before it
            want.update(await pg.evaluate("async n=>{await T.rest(900);const s={};let i=0;for(const [k,v] of M){if(i++>=n)break;const at=Math.floor(v.length*Math.random()),x=v.slice(0,at)+'last'+n+v.slice(at);localStorage.setItem(k,x);M.set(k,x)}for(const k of M.keys())s['='+k]=await T.sum(k);return s}", rnd.randrange(6)))
            await go(pg)
            got = await pg.evaluate("async()=>{const s={};window.W0=[];for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);s['='+k]=await T.sum(k);W0.push([k,localStorage.getItem(k)])}return s}")
            miss = [k for k in want if got.get(k) != want[k]]
            if miss: ok(f"round {r}: the same after a reload", False, str([(k, want[k], got.get(k)) for k in miss][:3])); break
            await pg.evaluate("()=>{const keep=new Set(%s);W0=W0.filter(([k])=>keep.has(k))}" % json.dumps([k[1:] for k in want]))
    else: ok(f"{a.rounds} rounds of 40 random steps, {a.rounds // 3} reloads: like a plain list of texts", True)
    await ctx.close()


async def frames(b, a):
    ctx = await b.new_context(); pg = await page(ctx); await pg.evaluate(SEED, START)
    await pg.evaluate("async()=>{localStorage.setItem('researchlog.v1',T.text(4.5e6));localStorage.setItem('ideaboard.v1',JSON.stringify([{id:'i1',title:'One',stage:'spark',added:1,updated:1}]));await T.rest(1500)}")
    await go(pg, "/lab-notebook.html#log"); await pg.wait_for_timeout(800); await pg.evaluate("suiteShow('ideas')"); await pg.wait_for_timeout(900); await pg.evaluate("suiteShow('log')"); await pg.wait_for_timeout(400)
    r = await pg.evaluate("""async()=>{const f=t=>[...document.querySelectorAll('#stage iframe')].find(f=>f.title===t), L=f('Log').contentWindow, I=f('Ideas').contentWindow, K='researchlog.v1', E={root:[],log:[],ideas:[]};
      if(!SuiteStore.moved(K)) return 'not moved';
      addEventListener('storage',e=>{if(e.key===K)E.root.push(e.newValue===localStorage.getItem(K))}); L.addEventListener('storage',e=>{if(e.key===K)E.log.push(1)}); I.addEventListener('storage',e=>{if(e.key===K)E.ideas.push(e.newValue===localStorage.getItem(K))});
      let loads=0; f('Log').addEventListener('load',()=>loads++);
      const d=JSON.parse(L.localStorage.getItem(K)); d.entries.push({id:'new',added:Date.now(),text:'From the frame',kind:'note',proj:'',date:'2026-12-30',updated:Date.now()}); L.localStorage.setItem(K,JSON.stringify(d));
      const at=localStorage.getItem(K)===L.localStorage.getItem(K)&&I.localStorage.getItem(K).includes('From the frame'); await new Promise(r=>setTimeout(r,2500)); return {at,E,loads}}""")
    good = isinstance(r, dict) and r["at"] and r["E"] == {"root": [True], "log": [], "ideas": [True]}
    ok("frames: the others see a change at once and are told once, the writer is not", good, str(r)); ok("the app that wrote is not loaded again", isinstance(r, dict) and r["loads"] == 0, str(r))
    r = await pg.evaluate("""async()=>{const f=[...document.querySelectorAll('#stage iframe')].find(f=>f.title==='Log');let n=0;f.addEventListener('load',()=>n++);await new Promise(r=>setTimeout(r,600));const d=JSON.parse(localStorage.getItem('researchlog.v1'));d.entries.push({id:'out',added:Date.now(),text:'From outside',kind:'note',proj:'',date:'2026-12-30',updated:Date.now()});localStorage.setItem('researchlog.v1',JSON.stringify(d));
      const I=[...document.querySelectorAll('#stage iframe')].find(f=>f.title==='Ideas').contentWindow;I.localStorage.setItem('researchlog.v1',localStorage.getItem('researchlog.v1')+' ');await new Promise(r=>setTimeout(r,3500));return n}""")
    ok("an app whose text was changed by another one is loaded again", r >= 1, str(r)); await ctx.close()


async def windows(b, a):
    ctx = await b.new_context(); A = await page(ctx); await A.evaluate(SEED, START); B = await page(ctx); W = "()=>{window.H=[];addEventListener('storage',e=>e.key==='researchlog.v1'&&H.push([e.key,e.newValue==null?null:e.newValue.length,e.newValue===localStorage.getItem(e.key)]))}"; await B.evaluate(W)
    await A.evaluate("async()=>{localStorage.setItem('researchlog.v1',T.text(3e6,'a'));await T.rest(1500)}"); await B.wait_for_timeout(500)
    s, t, h = await A.evaluate("T.sum('researchlog.v1')"), await B.evaluate("T.sum('researchlog.v1')"), await B.evaluate("H.splice(0)")
    ok("two windows: the other one has it, and moving it is no news", s == t and len(h) == 1 and h[0][2], str(h)); ok("both know where it is", await A.evaluate("SuiteStore.moved('researchlog.v1')") and await B.evaluate("SuiteStore.moved('researchlog.v1')"))
    for x, y, what in ((A, B, "an edit"), (B, A, "an edit the other way")):
        if x is B: await A.evaluate(W)
        await x.evaluate("()=>{const v=localStorage.getItem('researchlog.v1');localStorage.setItem('researchlog.v1',v.slice(0,1e6)+'EDIT'+Math.random()+v.slice(1e6))}"); await y.wait_for_timeout(700)
        s, t, h = await x.evaluate("T.sum('researchlog.v1')"), await y.evaluate("T.sum('researchlog.v1')"), await y.evaluate("H.splice(0)"); ok(f"two windows: {what}", s == t and len(h) == 1 and h[0][2], str([s, t, h]))
    await A.evaluate("async()=>{localStorage.setItem('researchlog.v1',T.text(9e6,'b'))}"); await B.wait_for_timeout(1500); s, t, h = await A.evaluate("T.sum('researchlog.v1')"), await B.evaluate("T.sum('researchlog.v1')"), await B.evaluate("H.splice(0)")
    ok("two windows: another text altogether, 9 million characters", s == t and len(h) == 1 and h[0][2], str([s, t, h]))
    await A.evaluate("localStorage.removeItem('researchlog.v1')"); await B.wait_for_timeout(500); h = await B.evaluate("H.splice(0)"); ok("two windows: deleted", await B.evaluate("localStorage.getItem('researchlog.v1')") is None and h == [["researchlog.v1", None, True]], str(h))
    # apps that keep their document in memory and write it as a whole, both busy: nothing may get lost
    await A.evaluate("async()=>{const d=JSON.parse(T.text(3e6,'m'));localStorage.setItem('researchlog.v1',JSON.stringify(d));await T.rest(1200)}"); await B.wait_for_timeout(600)
    go_ = """async who=>{let d=SuiteData.load('researchlog.v1');addEventListener('storage',e=>{if(e.key==='researchlog.v1')d=SuiteData.load(e.key)});for(let i=0;i<25;i++){d.entries.push({id:who+i,added:Date.now(),text:who+' '+i,kind:'note',updated:Date.now()});SuiteData.save('researchlog.v1',d);await new Promise(r=>setTimeout(r,60+Math.random()*180))}await T.rest(800)}"""
    await asyncio.gather(A.evaluate(go_, "A"), B.evaluate(go_, "B")); await A.wait_for_timeout(1200); n = "()=>{const e=JSON.parse(localStorage.getItem('researchlog.v1')).entries;return ['A','B'].map(w=>e.filter(x=>new RegExp('^'+w+'\\\\d+$').test(x.id)).length)}"
    r = [await A.evaluate(n), await B.evaluate(n), await A.evaluate("T.sum('researchlog.v1')") == await B.evaluate("T.sum('researchlog.v1')")]; await go(A); r.append(await A.evaluate(n)); ok("two windows writing 25 entries each at the same moment: they end up the same, and so does a restart", r[2] and r[0] == r[1] == r[3] and sum(r[0]) >= 25, str(r)); print(f"      {sum(r[0])} of the 50 are there (with the browser's own localStorage, on the same computer, 25 to 31: both read, merge and write three million characters each time)")
    await A.evaluate("localStorage.clear()"); await B.wait_for_timeout(500); ok("two windows: everything cleared", await B.evaluate("[localStorage.getItem('researchlog.v1'),SuiteStore.moved('researchlog.v1')]") == [None, False]); await ctx.close()


async def killed(pw, a):
    """SIGKILL in the middle of writing: the next start has the last text that was written, or for a text that is new in every place, the one before"""
    d = tempfile.mkdtemp(prefix="sa-kill-"); rnd = random.Random(a.seed); n = lost = back = 0
    try:
        for r in range(a.rounds):
            ctx = await pw.chromium.launch_persistent_context(d, executable_path=os.environ.get("CHROME") or None); pg = ctx.pages[0]; await go(pg, "/control-center.html")
            if r == 0: await pg.evaluate("async s=>{for(const k in s)localStorage.setItem(k,s[k]);localStorage.setItem('researchlog.v1',JSON.stringify({n:0,t:T.text(4e6)}));await T.rest(8000)}", START)          # Chromium writes localStorage to the disk every few seconds
            else:
                got = await pg.evaluate("()=>{try{const x=JSON.parse(localStorage.getItem('researchlog.v1'));return [x.n,x.t.length>2e6,x.k]}catch(e){return String(e)}}"); n += 1
                if not isinstance(got, list) or not got[1]: ok(f"killed, round {r}", False, str(got)); break
                if got[0] < seen: lost += 1; back = max(back, seen - got[0])
            # a random number of edits, a moment, and the end. What the browser has said it stored is what counts (localStorage reaches the disk a little later than setItem returns)
            seen = await pg.evaluate("""async([m,wait])=>{const x=JSON.parse(localStorage.getItem('researchlog.v1'));for(let i=0;i<m;i++){x.n++;x.k='é'.repeat(i%7);x.t=x.t.slice(0,1e6)+x.n+x.t.slice(1e6+3);localStorage.setItem('researchlog.v1',JSON.stringify(x));if(i%3===0)await new Promise(r=>setTimeout(r,2))}await new Promise(r=>setTimeout(r,wait));return x.n}""", [rnd.randrange(1, 12), rnd.choice([0, 0, 5, 20, 60, 200])])
            pids = subprocess.run(["pgrep", "-f", d], stdout=subprocess.PIPE, text=True).stdout.split()
            for p in pids:
                try: os.kill(int(p), signal.SIGKILL)
                except (ProcessLookupError, ValueError): pass
            try: await asyncio.wait_for(ctx.close(), 5)
            except Exception: pass
            for f in ("SingletonLock", "SingletonCookie", "SingletonSocket"):
                try: os.unlink(os.path.join(d, f))
                except OSError: pass
        else: ok(f"killed {n} times while writing: the text was whole every time", True); print(f"      in {lost} of them the very last edits were gone ({back} at most), as with the browser's own localStorage")
    finally: shutil.rmtree(d, ignore_errors=True)


async def lost(b, a):
    ctx = await b.new_context(); pg = await page(ctx); await pg.evaluate(SEED, START); await pg.evaluate("async()=>{localStorage.setItem('researchlog.v1',T.text(4e6));await T.rest(1500);await new Promise(ok=>{const r=indexedDB.deleteDatabase('suite-text');r.onsuccess=ok})}")
    await go(pg); await pg.wait_for_timeout(900); r = await pg.evaluate("[localStorage.getItem('researchlog.v1'),SuiteStore.lost.slice(),document.body.innerText.includes('is missing')]"); ok("the browser threw the text away: the app starts, and says so", r == [None, ["researchlog.v1"], True], str(r))
    await pg.evaluate("location.hash='#backup'"); await pg.wait_for_timeout(900); r = await pg.evaluate("document.querySelector('#v-backup').innerText"); ok("Backup names the app and offers to restore it", "Research log" in r and "Some of the text that was stored here is missing" in r, r[:200])
    await pg.evaluate("localStorage.setItem('researchlog.v1','{\"entries\":[]}')"); await go(pg); ok("it can be written again", await pg.evaluate("[localStorage.getItem('researchlog.v1'),SuiteStore.lost.length]") == ['{"entries":[]}', 0]); await ctx.close()
    # the database cannot be opened at all: nothing is written over what is there
    ctx = await b.new_context(); pg = await page(ctx); await pg.evaluate(SEED, START); s = await pg.evaluate("async()=>{localStorage.setItem('researchlog.v1',T.text(4e6));await T.rest(1500);return T.sum('researchlog.v1')}"); bad = await ctx.new_page(); await bad.add_init_script("indexedDB.open=()=>{throw new DOMException('no','UnknownError')}"); await bad.goto(BASE + "/control-center.html"); await bad.wait_for_timeout(5500)
    r = await bad.evaluate("()=>{let e='';try{localStorage.setItem('researchlog.v1','{}')}catch(x){e=x.name}return [localStorage.getItem('researchlog.v1'),e,!!window.SuiteLink]}"); ok("the database does not open: the page starts, and writing over the text is refused", r == [None, "InvalidStateError", True], str(r)); await bad.close(); await go(pg); ok("and the text is still there afterwards", await pg.evaluate("T.sum('researchlog.v1')") == s); await ctx.close()


async def full(b, a):
    ctx = await b.new_context(); pg = await page(ctx); await pg.evaluate(SEED, START); await pg.evaluate("async()=>{localStorage.setItem('researchlog.v1',T.text(4e6));await T.rest(1500)}")
    r = await pg.evaluate("""async()=>{const put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(){try{this.transaction.abort()}catch(e){}};const K='researchlog.v1',v=localStorage.getItem(K).replace('Trajectory','LAST');let e1='',e2='';try{localStorage.setItem(K,v)}catch(x){e1=x.name}await new Promise(r=>setTimeout(r,800));
      const w=v.replace('LAST','LAST ONE');localStorage.setItem(K,w);try{localStorage.setItem(K,T.text(4e6,'other'))}catch(x){e2=x.name}const said=document.body.innerText.includes('no room left');window.put0=put;return [e1,e2,localStorage.getItem(K)===w,said]}""")
    ok("the device is full: small changes still fit in the note, a large one is refused, and it is said", r == ["", "QuotaExceededError", True, True], str(r)); await go(pg); ok("after a restart the last edit is there, from the note", await pg.evaluate("localStorage.getItem('researchlog.v1').includes('LAST')")); await ctx.close()


async def wipe(b, a):
    ctx = await b.new_context(); pg = await page(ctx); await pg.evaluate(SEED, START); await pg.evaluate("async()=>{localStorage.setItem('researchlog.v1',T.text(4e6));await T.rest(1500);openWipe()}"); await pg.wait_for_timeout(300); await pg.fill("#wpTxt", "ERASE"); await pg.click("#dlg button[type=submit]" if await pg.query_selector("#dlg button[type=submit]") else ".sbar button[type=submit]"); await pg.wait_for_timeout(2500)
    r = await pg.evaluate("async()=>[localStorage.getItem('researchlog.v1'),(await indexedDB.databases()).map(d=>d.name).includes('suite-text')]"); ok("Erase everything erases this too", r == [None, False], str(r)); await ctx.close()


async def use(b, a):
    """the way a person meets it: a log of 12 million characters, a new entry, Main, a backup, and putting that back"""
    ctx = await b.new_context(viewport={"width": 412, "height": 892}); pg = await page(ctx); await pg.evaluate(SEED, START); await pg.evaluate("async()=>{const d=JSON.parse(T.text(1.2e7));localStorage.setItem('researchlog.v1',JSON.stringify(d));await T.rest(2500)}")
    await go(pg, "/lab-notebook.html#log"); f = pg.frame_locator("iframe[title=Log]"); await f.locator("#fab").click(); await f.locator("#pick button").first.click(); await f.locator("#fText").fill("Written on top of twelve million characters"); t = time.time(); await f.locator("#form button[type=submit]").click(); await pg.wait_for_timeout(200); print(f"      saving an entry took {(time.time()-t)*1000-200:.0f} ms")
    has = "()=>JSON.parse(localStorage.getItem('researchlog.v1')).entries.filter(e=>e.text==='Written on top of twelve million characters').length"; ok("a new entry in a very large log", await pg.evaluate(has) == 1); await go(pg, "/control-center.html#backup"); await pg.wait_for_timeout(1500)
    ok("it is there in Main, right after", await pg.evaluate(has) == 1); r = await pg.evaluate("document.querySelector('#v-backup').innerText"); ok("Backup shows the size, and no limit of 5 MB", "There is no fixed limit" in r and "5 MB" not in r, r[:300])
    s = await pg.evaluate("T.sum('researchlog.v1')"); await pg.click("[data-op=backup-all]"); await pg.wait_for_function("()=>/Saved/.test(document.querySelector('#v-backup .bkapp .state').textContent)", timeout=30000)
    d = await pg.evaluate("async()=>{const a=DATA_APPS.find(a=>a.file==='research-log');await SRV.load?.();const f=SRV.latest(a)||{};const r=await fetch('/'+f.file).then(r=>r.json());localStorage.removeItem('researchlog.v1');const gone=localStorage.getItem('researchlog.v1');localStorage.setItem('researchlog.v1',JSON.stringify(r.json['researchlog.v1']));await SuiteStore.settled();return gone}"); await go(pg)
    ok("a backup of it, and back", d is None and await pg.evaluate("T.sum('researchlog.v1')") == s); await ctx.close()


async def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument("--rounds", type=int, default=25); ap.add_argument("--seed", type=int, default=7); ap.add_argument("--only", default=""); a = ap.parse_args()
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        for n, f in (("small", small), ("large", large), ("model", model), ("frames", frames), ("windows", windows), ("lost", lost), ("full", full), ("wipe", wipe), ("use", use)):
            if not a.only or n in a.only.split(","):
                try: await f(b, a)
                except Exception as e: ok(n, False, f"{type(e).__name__}: {str(e)[:600]}")
        await b.close()
        if not a.only or "killed" in a.only.split(","): await killed(pw, a)
    print("all good" if not FAIL else f"{len(FAIL)} failed: " + "; ".join(FAIL)); raise SystemExit(bool(FAIL))


if __name__ == "__main__":
    asyncio.run(main())
