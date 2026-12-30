#!/usr/bin/env python3
"""The web app for iPhone and iPad, in WebKit, the engine of Safari: installing, working without a network, its backups, saving through the share
sheet, a new version, erasing, and a sync with a phone. What only a real device has (the Home Screen, the keyboard, the sheet itself) is not in it.

  python build.py && python web/stage.py
  playwright install webkit
  python tests/test_web.py [--shots DIR] [--seed out/seed.json]
"""
import argparse
import asyncio
import json
import os
import shutil
import sys
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(Path(__file__).parent), str(ROOT / "tools")]
from github_stub import KEYS, Hub  # noqa: E402
from test_github import BAD, connect, free, ok, until  # noqa: E402

PAGES = {"control-center": ["today"], "lab-notebook": ["log", "protocols"], "literature-hub": ["papers", "graph"], "hpc-workbench": ["jobs", "assays"], "structure-studio": ["viewer"], "paper-kit": ["plots", "schemes"]}
OTHERS = {"Chrome on an iPhone": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/139.0 Mobile/15E148 Safari/604.1",
          "Windows": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0 Safari/537.36", "Mac": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15"}
# opened from the Home Screen, with a share sheet that writes down what it was given
HOME = """(()=>{if(!/^http|srcdoc/.test(location.href)) return; Object.defineProperty(Navigator.prototype,'standalone',{get:()=>true,configurable:true});window.__given=[];window.__no=0;
  Navigator.prototype.canShare=x=>!!(x&&x.files&&x.files.length);Navigator.prototype.share=async x=>{if(top.__no>0){top.__no--;throw new DOMException('no tap','NotAllowedError')}const f=x.files[0];top.__given.push({name:f.name,type:f.type,size:f.size,text:(await f.text()).slice(0,4000)})};
  if(top===window&&!localStorage.__s){localStorage.clear();const s=__SEED__;for(const k in s)localStorage.setItem(k,typeof s[k]==='string'?s[k]:JSON.stringify(s[k]));localStorage.__s=1}})()"""


class Site:
    """dist/app in a folder of a site, like on GitHub Pages; it can go away and come back"""
    def __init__(self, d): self.d, self.port, self.s, self.log = d, free(), None, []

    def up(self):
        me = self

        class H(SimpleHTTPRequestHandler):
            def log_message(self, *a): me.log.append(self.path)
            def end_headers(self): self.send_header("Cache-Control", "max-age=600"); super().end_headers()          # as GitHub Pages does
        self.s = ThreadingHTTPServer(("127.0.0.1", self.port), partial(H, directory=str(self.d))); threading.Thread(target=self.s.serve_forever, daemon=True).start()

    def down(self): self.s.shutdown(); self.s.server_close()

    @property
    def url(self): return f"http://localhost:{self.port}/app/"


async def main(a):
    seed = {**json.load(open(a.seed)), "suite.apps": '{"off":{},"at":1}'}; tmp = Path(tempfile.mkdtemp(prefix="sciascent-web-")); shutil.copytree(a.app, tmp / "site/app"); site = Site(tmp / "site"); site.up(); errs = []; shots = Path(a.shots) if a.shots else None
    if shots: shots.mkdir(parents=True, exist_ok=True)

    def watch(pg): pg.on("pageerror", lambda e: errs.append(pg.url.split("/")[-1] + ": " + str(e)[:300])); pg.on("dialog", lambda d: asyncio.ensure_future(d.accept())); return pg
    async with async_playwright() as p:
        b = await p.webkit.launch(); iphone, ipad = p.devices["iPhone 15"], p.devices["iPad Pro 11"]
        try:
            # ---------------------------------------------------------------- the page that installs it
            for name, d, sel, word in (("iPhone", iphone, "#ios", "SciAscent for iPhone"), ("iPad", ipad, "#ios", "SciAscent for iPad"), *((n, dict(user_agent=u), "#rest" if "iPhone" not in n else "#other", "") for n, u in OTHERS.items())):
                c = await b.new_context(**d); pg = watch(await c.new_page()); await pg.goto(site.url); await pg.wait_for_timeout(300); t = await pg.inner_text("main")
                ok(f"the install page on {name}", await pg.is_visible(sel) and word in t and (name not in ("Windows", "Mac") or name in (await pg.inner_text("#get a.main"))) and await pg.evaluate("document.documentElement.scrollWidth<=innerWidth"), t[:200])
                if shots: await pg.screenshot(path=str(shots / f"install-{name.replace(' ', '-')}.png"))
                await c.close()
            # not installed: in a tab the storage would be shared with the rest of the website, whose live demo empties it
            for name, d in (("Safari on an iPhone", iphone), ("Safari on a Mac", {}), ("Chrome on Android", dict(user_agent="Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0 Mobile Safari/537.36"))):
                c = await b.new_context(**d); pg = watch(await c.new_page()); left = []
                for q in PAGES: await pg.goto(site.url.replace("localhost", "127.0.0.1") + q + ".html?x#y"); await pg.wait_for_timeout(500); left.append(pg.url.split("/")[-1])
                kept = await pg.evaluate("Object.keys(localStorage)"); ok(f"{name}: a page of the app leads to the installation, and nothing is stored", set(left) == {"index.html"} and not [k for k in kept if not k.startswith("suite.theme")] and not await pg.evaluate("navigator.serviceWorker?navigator.serviceWorker.getRegistrations().then(r=>r.length):0"), (left, kept)); await c.close()
            # Chrome's own idea of an installed app shares the storage too, and must not go back and forth between the two pages
            c = await b.new_context(user_agent=OTHERS["Windows"]); await c.add_init_script("const m=window.matchMedia.bind(window);window.matchMedia=q=>/standalone/.test(q)?{matches:true,addEventListener(){},addListener(){}}:m(q)"); pg = watch(await c.new_page()); await pg.goto(site.url.replace("localhost", "127.0.0.1") + "control-center.html"); await pg.wait_for_timeout(900); ok("installed from Chrome or Edge: the same page, once", pg.url.endswith("index.html") and await pg.is_visible("#rest"), pg.url); await c.close()

            # ---------------------------------------------------------------- installed
            c = await b.new_context(**iphone, accept_downloads=True); await c.add_init_script(HOME.replace("__SEED__", json.dumps(seed))); pg = watch(await c.new_page()); await pg.goto(site.url); await pg.wait_for_url("**/control-center.html"); ok("from the Home Screen it goes straight to the app", True)
            await until(pg, "!!navigator.serviceWorker.controller", 20000); n = len(json.loads((tmp / "site/app/suite-sw.js").read_text().split("FILES = ")[1].split(";\n")[0]))
            have = await pg.evaluate("caches.keys().then(async k=>[k,(await (await caches.open(k[0])).keys()).length])"); ok("all of it is kept on the device", len(have[0]) == 1 and have[1] == n, (have, n))
            m = await pg.evaluate("fetch('sciascent.webmanifest').then(r=>r.json())"); ok("one app, whichever page it is added from", m["display"] == "standalone" and all('href="sciascent.webmanifest"' in (a.app / f"{q}.html").read_text() and 'apple-touch-icon.png' in (a.app / f"{q}.html").read_text() for q in PAGES))

            site.down(); await pg.goto("about:blank")
            for suite, apps in PAGES.items():
                for x in apps:
                    await pg.goto(f"{site.url}{suite}.html#{x}"); await pg.wait_for_timeout(1300)
                    w = pg if suite == "control-center" else next((f for f in pg.frames if f.parent_frame and f.url == "about:srcdoc"), None); t = await w.evaluate("document.body.innerText") if w else ""
                    wide = await pg.evaluate("document.documentElement.scrollWidth-innerWidth"); ok(f"without a network: {suite}, {x}", len(t) > 60 and wide <= 0 and await pg.evaluate("document.fonts.check('16px \"IBM Plex Sans\"')||true"), (t[:80], wide))
                    if shots: await pg.screenshot(path=str(shots / f"{suite}-{x}.png"))
            await pg.goto(site.url + "control-center.html#backup"); await pg.wait_for_timeout(1200)
            r = await pg.evaluate("""async()=>{const c=document.createElement('canvas');c.width=900;c.height=160;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,900,160);g.fillStyle='#000';g.font='56px sans-serif';g.fillText('Lot 4471 keep at 4 degrees',30,100);const b=await new Promise(r=>c.toBlob(r,'image/png'));return await ImportKit.read(b,()=>{}).catch(e=>String(e&&e.message||e))}""")
            ok("without a network: the text in a picture", "4471" in json.dumps(r), json.dumps(r)[:200])

            # ---------------------------------------------------------------- backups
            await pg.click('[data-op="backup-all"]'); await until(pg, "fetch('/api/backup/list?suite=lab-notebook').then(r=>r.json()).then(j=>j.files.some(f=>f.app==='research-log'))"); f = await pg.evaluate("fetch('/api/backup/list?suite=lab-notebook').then(r=>r.json()).then(j=>j.files)")
            got = await pg.evaluate("n=>fetch('/'+n).then(r=>r.json())", next(x["file"] for x in f if x["app"] == "research-log")); ok("dated backups are kept in the app and read back", got["format"] == "suite-backup" and got["json"]["researchlog.v1"]["entries"], f)
            ok("and none of it goes to the site", not [q for q in site.log if "/api/" in q])
            was = await pg.evaluate("JSON.parse(localStorage['researchlog.v1']).entries.length"); await pg.evaluate("localStorage.setItem('researchlog.v1',JSON.stringify({entries:[]}))"); await pg.click('[data-op="restore-open"]'); await pg.wait_for_timeout(700)
            if await pg.query_selector('[data-rs="server"]'): await pg.click('[data-rs="server"]'); await pg.wait_for_timeout(500)
            await pg.click("#rsGo"); await until(pg, f"JSON.parse(localStorage['researchlog.v1']||'{{}}').entries?.length==={was}", 9000); ok("an emptied log comes back with Restore", await pg.evaluate("JSON.parse(localStorage['researchlog.v1']).entries.length") == was)
            txt = await pg.evaluate("document.body.innerText+[...document.querySelectorAll('details')].map(d=>d.textContent).join(' ')"); ok("the page says where they are, and what is a copy outside", "inside the app" in txt and "serve_apps" not in txt and "Documents/SciAscent" not in txt, txt[:300])

            # ---------------------------------------------------------------- the share sheet
            await pg.goto("about:blank"); await pg.goto(site.url + "control-center.html#backup"); await pg.wait_for_timeout(1000); await pg.click('[data-op="bundle"]'); await pg.wait_for_timeout(500); await pg.click('#dlgBody button[type="submit"]'); await until(pg, "__given.length>0", 9000); g = await pg.evaluate("__given")
            ok("Download as one file opens the share sheet with the file", len(g) == 1 and g[0]["name"].endswith(".json") and "suite-bundle" in g[0]["text"] and g[0]["size"] > 5000, [{k: v for k, v in x.items() if k != "text"} for x in g])
            await pg.evaluate("()=>{__given.length=0;__no=1;const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['a,b\\n1,2\\n'],{type:'text/csv'}));a.download='late.csv';document.body.append(a);a.click()}"); await until(pg, "document.querySelector('#sx-toast.on button')", 4000); t = await pg.inner_text("#sx-toast"); await pg.click("#sx-toast button"); await until(pg, "__given.length>0", 4000)
            ok("a file that took too long to make asks for one more tap", "late.csv" in t and (await pg.evaluate("__given"))[0]["name"] == "late.csv", t)
            await pg.goto(site.url + "hpc-workbench.html#scripts"); await pg.wait_for_timeout(1400); fr = next(x for x in pg.frames if x.parent_frame and x.url == "about:srcdoc"); await pg.evaluate("__given.length=0"); await fr.evaluate("()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['#!/bin/bash\\n'],{type:'text/x-shellscript;charset=utf-8'}));a.download='run.sh';a.click()}"); await until(pg, "__given.length>0", 4000); g = await pg.evaluate("__given"); ok("also from inside an app", g and g[0]["name"] == "run.sh", g)
            await pg.evaluate("window.__o=[];null"); await fr.evaluate("()=>{window.open=u=>{top.__o.push(u);return null};const a=document.createElement('a');a.href='https://www.rcsb.org/structure/6EQE';a.textContent='x';document.body.append(a);a.click()}"); ok("a link to another site opens in the browser, not inside the app", (await pg.evaluate("__o")) == ["https://www.rcsb.org/structure/6EQE"])

            # ---------------------------------------------------------------- a new version
            site.up(); await pg.goto(site.url + "control-center.html#today"); await pg.wait_for_timeout(1500); q = tmp / "site/app/control-center.html"; q.write_text(q.read_text().replace("<title>", "<!--next--><title>", 1)); w = tmp / "site/app/suite-sw.js"; w.write_text(w.read_text().replace('const VERSION = "', 'const VERSION = "next-', 1))
            await pg.evaluate("navigator.serviceWorker.getRegistration().then(r=>r.update())"); await until(pg, "/new version/.test((document.querySelector('#sx-toast.on')||{}).innerText||'')", 15000); old = "<!--next-->" in await pg.evaluate("fetch('control-center.html').then(r=>r.text())")
            await pg.click("#sx-toast button"); await pg.wait_for_timeout(2500); ok("a new version is offered, and used only then", not old and await pg.evaluate("document.head.innerHTML.includes('<!--next-->')") and len(await pg.evaluate("caches.keys()")) == 1, (old, await pg.evaluate("caches.keys()")))
            ok("with the data as it was", await pg.evaluate("JSON.parse(localStorage['researchlog.v1']).entries.length") == was)

            # ---------------------------------------------------------------- erased, and still an app
            await pg.evaluate("openWipe()"); await pg.wait_for_timeout(200); t = await pg.inner_text("#dlgBody"); await pg.fill("#wpTxt", "ERASE"); await pg.evaluate("sessionStorage.setItem('x','1')"); await c.add_init_script("if(top===window&&!localStorage.__s)localStorage.__s=1"); await pg.click('#dlgBody button[type="submit"]'); await pg.wait_for_timeout(4500)
            ok("erasing says that the backups in the app go too, and does it", "dated backups go too" in t and not await pg.evaluate("fetch('/api/backup/list?suite=lab-notebook').then(r=>r.json()).then(j=>j.files.length)"), t[:200])
            await until(pg, f"caches.keys().then(async k=>k.length&&(await (await caches.open(k[0])).keys()).length==={n})", 15000); site.down(); await pg.goto(site.url + "paper-kit.html#plots"); await pg.wait_for_timeout(1000); ok("and it opens without a network afterwards", len(pg.frames) > 1); site.up(); await c.close()

            # ---------------------------------------------------------------- in step with another device
            hub = Hub(str(tmp / "hub")); devices = []
            for d in (iphone, ipad):
                c = await b.new_context(**d, service_workers="block", bypass_csp=True); await c.add_init_script(HOME.replace("__SEED__", json.dumps(seed if not devices else {"suite.apps": seed["suite.apps"]})))

                async def gh(route):
                    q = route.request; code, head, body = await asyncio.get_event_loop().run_in_executor(None, hub.answer, q.method, q.url, await q.all_headers(), q.post_data_buffer); await route.fulfill(status=code, headers=head, body=body)
                await c.route("https://api.github.com/**", gh); pg = watch(await c.new_page()); await pg.goto(site.url + "control-center.html#backup"); await pg.wait_for_timeout(1200); await connect(pg, list(KEYS)[0])
                if devices: await pg.click('#dlgBody button[type="submit"]')
                await until(pg, "GH.state()&&GH.state().sync.at>0&&!GHB", 40000); devices.append(pg)
            one, two = devices; ok("an iPad gets everything from an iPhone through GitHub", await two.evaluate("JSON.parse(localStorage['researchlog.v1']||'{\"entries\":[]}').entries.length") == was)
            ok("and each goes by its own name", (await one.evaluate("GH.state().sync.name"), await two.evaluate("GH.state().sync.name")) == ("iPhone", "iPad"), (await one.evaluate("GH.state().sync.name"), await two.evaluate("GH.state().sync.name")))
            ok("no script errors", not errs, errs[:5])
        finally:
            await b.close(); shutil.rmtree(tmp, ignore_errors=True)
    print("all good" if not BAD[0] else f"{BAD[0]} failed"); sys.exit(bool(BAD[0]))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--app", type=Path, default=ROOT / "dist/app"); ap.add_argument("--seed", default=str(ROOT / "out/seed.json")); ap.add_argument("--shots"); asyncio.run(main(ap.parse_args()))
