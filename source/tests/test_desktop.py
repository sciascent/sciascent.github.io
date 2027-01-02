#!/usr/bin/env python3
"""The computer app, as a program: its windows, backup folder, key, questions, downloads, drops and "Send to", and a sync with a phone.

Runs desktop/stage.py's folder with an Electron for this system (the version that is packaged for Windows), on a screen of its own.

  python desktop/stage.py
  python tests/test_desktop.py --electron PATH/electron [--app build/desktop/app] [--user NAME]     --user: run it as somebody else, for a root shell
"""
import argparse
import asyncio
import io
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image
from playwright.async_api import async_playwright

sys.path.insert(0, str(Path(__file__).parent))
from github_stub import KEYS, Hub  # noqa: E402
from test_github import BAD, FULL, Phone, connect, free, ok, until  # noqa: E402

ALL = list(KEYS)[0]


class Desk:
    def __init__(self, a, d):
        self.a, self.d, self.port = a, Path(d), free()
        for x in ("docs", "dl", "xdg"): (self.d / x).mkdir(parents=True, exist_ok=True)
        if a.user: subprocess.run(["chown", "-R", a.user, d]); os.chmod(d, 0o755)
        self.errs = []

    def cmd(self, *more, port=True):
        c = ["xvfb-run", "-a", "-s", "-screen 0 1500x1000x24"] if port else []
        c += [str(self.a.electron)] + ([f"--remote-debugging-port={self.port}", "--use-fake-device-for-media-stream", "--disable-dev-shm-usage", "--password-store=basic"] if port else ["--disable-dev-shm-usage"])
        return (["setpriv", f"--reuid={self.a.user}", f"--regid={self.a.user}", "--clear-groups"] if self.a.user else []) + c + [str(self.a.app), f"--data={self.d}/data", f"--documents={self.d}/docs", f"--downloads={self.d}/dl", *more]

    def env(self):
        e = {k: v for k, v in os.environ.items() if k not in ("NODE_OPTIONS", "NODE_EXTRA_CA_CERTS")}; e["XDG_RUNTIME_DIR"] = str(self.d / "xdg"); e["HOME"] = str(self.d); return e

    async def start(self, pw, *more):
        self.p = subprocess.Popen(self.cmd(*more), env=self.env(), stdout=open(self.d / "log.txt", "ab"), stderr=subprocess.STDOUT, start_new_session=True)
        for _ in range(60):
            try: self.b = await asyncio.wait_for(pw.chromium.connect_over_cdp(f"http://127.0.0.1:{self.port}"), 8); break
            except Exception: await asyncio.sleep(.4)
        await (await self.b.new_browser_cdp_session()).send("Browser.setDownloadBehavior", {"behavior": "default"})          # the program's own way, not the test tool's
        self.c = self.b.contexts[0]; self.c.on("page", lambda p: p.on("pageerror", lambda e: self.errs.append(str(e)[:300])))
        for _ in range(60):
            if self.c.pages and self.c.pages[0].url.startswith("app:"): break
            await asyncio.sleep(.2)
        pg = self.c.pages[0]; pg.on("pageerror", lambda e: self.errs.append(str(e)[:300])); await pg.wait_for_timeout(1500); return pg

    def again(self, *more):
        """the program started once more while it runs"""
        env = self.env(); env["DISPLAY"] = subprocess.run(f"tr '\\0' '\\n' < /proc/{self.main()}/environ | grep ^DISPLAY= | cut -d= -f2", shell=True, capture_output=True, text=True).stdout.strip()
        env["XAUTHORITY"] = subprocess.run(f"tr '\\0' '\\n' < /proc/{self.main()}/environ | grep ^XAUTHORITY= | cut -d= -f2", shell=True, capture_output=True, text=True).stdout.strip()
        return subprocess.run(self.cmd(*more, port=False), env=env, capture_output=True, timeout=30, cwd=str(self.d)).returncode

    def main(self):
        return next(p for p in subprocess.run(["pgrep", "-f", f"remote-debugging-port={self.port}"], capture_output=True, text=True).stdout.split() if Path(f"/proc/{p}/exe").exists() and os.readlink(f"/proc/{p}/exe") == str(self.a.electron.resolve()))

    def running(self): return self.p.poll() is None

    def stop(self):
        try: os.killpg(self.p.pid, signal.SIGTERM)
        except Exception: pass


async def wait(fn, ms=10000):
    for _ in range(ms // 100):
        if fn(): return True
        await asyncio.sleep(.1)
    return False


CLOCK = """const {Reminders}=require(process.argv[1]);let t=1e12;const got=[],r=new Reminders(i=>got.push(i.id),()=>t),out=[];
r.take([{id:'a',at:t+1000,kind:'timer',title:'x',open:'lab-notebook.html?pick=dates#deadlines'},{id:'late',at:t-13*36e5,title:'x'},{id:'hour',at:t-36e5,title:'x'},{id:'b',at:t+72e5,title:'y',open:'https://evil.example/'},null,7,{id:'',at:t+1,title:'z'}]);
out.push(got.join(),r.list.map(i=>i.id+i.kind+i.open).join());t+=1500;r.take([{id:'b',at:1e12+72e5,title:'y'}]);out.push(got.join());t+=8e6;r.look();out.push(got.join());r.take([{id:'b',at:1e12+72e5,title:'y'}]);out.push(got.join());clearTimeout(r.timer);console.log(JSON.stringify(out))"""


def reminders(a):
    """reminders.js by itself, with a clock that can be moved"""
    p = subprocess.run(["node", "-e", CLOCK, str((a.app / "reminders.js").resolve())], capture_output=True, text=True); r = json.loads(p.stdout or "[]")
    ok("reminders: an hour late is told, half a day late is not, and only pages of our own open", r[:2] == ["hour", "atimerlab-notebook.html?pick=dates#deadlines,bday"], r or p.stderr[-300:])
    ok("reminders: a new list does not lose what fell due just now", r[2:3] == ["hour,a"], r); ok("reminders: a computer that slept tells when it wakes, and each only once", r[3:] == ["hour,a,b", "hour,a,b"], r)


async def main(a):
    reminders(a); seed = json.load(open(a.seed)); tmp = tempfile.mkdtemp(prefix="sciascent-desk-"); os.chmod(tmp, 0o755); D = Desk(a, tmp + "/pc"); phones = []
    async with async_playwright() as pw:
        try:
            pg = await D.start(pw); win = lambda: [p for p in D.c.pages if p.url.startswith("app:")]
            ok("it opens on Main, as an app and not as a page", pg.url.startswith("app://sciascent/control-center.html") and await pg.evaluate("SuiteHost.desk&&SuiteHost.app&&isSecureContext"))
            await pg.evaluate("s=>{localStorage.clear();for(const k in s)localStorage.setItem(k,typeof s[k]==='string'?s[k]:JSON.stringify(s[k]))}", {**seed, "suite.apps": '{"off":{},"at":1}'}); await pg.reload(); await pg.wait_for_timeout(1200)

            # backups
            await pg.evaluate("sweep(true)"); await pg.wait_for_timeout(600); docs, prof = sorted(p.name for p in (D.d / "docs/SciAscent").glob("*")), sorted(p.name for p in (D.d / "data/backups").glob("*"))
            ok("backups go to Documents/SciAscent, with a copy in the profile", len(docs) > 10 and docs == prof and all(re.match(r"\d{4}-\d\d-\d\d_[a-z-]+_[a-z-]+\.json$", n) for n in docs), docs[:3])
            r = await pg.evaluate("async()=>{const L=(await(await fetch('/api/backup/list?suite=lab-notebook')).json()).files; return [L.length,(await(await fetch('/'+L[0].file)).json()).format]}"); ok("and are listed and read back", r[0] >= 4 and r[1] == "suite-backup", r)
            r = await pg.evaluate("Promise.all(['/api/backup/list?suite=../x','/../package.json','/..%2f..%2fmain.js','/api/relay?url='+encodeURIComponent('https://example.com/'),'/api/relay?url='+encodeURIComponent('http://files.rcsb.org/x'),'/none.html'].map(u=>fetch(u).then(r=>r.status)))"); ok("no way out of its folders, and the relay only knows its hosts", r == [400, 404, 404, 403, 403, 404], r)
            # the key
            r = await pg.evaluate("async()=>{await fetch('/api/keep?name=github',{method:'POST',headers:{'X-Keep':'ghp_secret'}}); return (await(await fetch('/api/keep?name=github')).json()).value}"); f = (D.d / "data/keep.json").read_text(); await pg.evaluate("fetch('/api/keep?name=github',{method:'POST',headers:{'X-Keep':'-'}})")
            ok("the key is kept, and not as plain text", r == "ghp_secret" and "ghp_secret" not in f, f)
            # questions
            async def question(js, act):
                t = asyncio.ensure_future(pg.evaluate(js)); q = None
                for _ in range(80):
                    for p in [x for c in D.b.contexts for x in c.pages]:
                        if p.url.startswith("data:"): q = p
                    if q: break
                    await asyncio.sleep(.1)
                await q.wait_for_timeout(250)
                try: await act(q)
                except Exception as e:                                        # it is gone before the key is up again
                    if "closed" not in str(e): raise
                return await asyncio.wait_for(t, 10)
            async def typed(q): await q.fill("#v", "Lipase <MD>"); await q.press("#v", "Enter")
            r1 = await question("prompt('Name of the new project','old')", typed); r2 = await question("prompt('x','y')", lambda q: q.keyboard.press("Escape")); r3 = await question("confirm('Delete it?\\n\\nReally <img src=x>')", lambda q: q.click("#ok")); r4 = await question("confirm('Delete it?')", lambda q: q.click("#no"))
            ok("prompt and confirm ask in a window and wait for the answer", [r1, r2, r3, r4] == ["Lipase <MD>", None, True, False], [r1, r2, r3, r4])
            # downloads
            await pg.evaluate("saveFile('table: a.csv','a,b\\n1,2\\n')"); await pg.evaluate("saveFile('table: a.csv','second\\n')"); await wait(lambda: len(list((D.d / "dl").glob("*.csv"))) == 2); L = sorted(p.name for p in (D.d / "dl").iterdir())
            ok("what is saved goes to Downloads, beside one of the same name", L == ["table_ a (2).csv", "table_ a.csv"] and (D.d / "dl/table_ a.csv").read_text().startswith("a,b"), L); ok("and it says so", await until(pg, "[...document.querySelectorAll('.sx-toast')].some(x=>x.innerText.includes('Saved table_ a'))", 4000))
            # drops, pastes, Send to
            await pg.evaluate("()=>{const d=new DataTransfer();d.setData('text/uri-list','https://doi.org/10.1021/acscatal.0c05019');document.body.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:d}))}")
            ok("a link dropped on the window opens Import", await until(pg, "!!document.querySelector('#dlg[open]')&&document.querySelector('#dlgBody').innerText.length>40", 8000)); await pg.keyboard.press("Escape"); await pg.wait_for_timeout(500)
            shot = await pg.evaluate("""async()=>{const c=document.createElement('canvas');c.width=1000;c.height=260;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,1000,260);g.fillStyle='#000';g.font='34px sans-serif';g.fillText('Lid dynamics of lipases at an interface',40,90);g.fillText('https://doi.org/10.1021/acscatal.0c05019',40,160);return c.toDataURL('image/png')}""")
            import base64; pic = D.d / "note.png"; pic.write_bytes(base64.b64decode(shot.split(",")[1])); os.chmod(pic, 0o644); D.again(str(pic)); await wait(lambda: any("#" in p.url for p in win()), 3000)
            t = None
            for _ in range(100):
                for p in win():
                    if p.url.startswith("app://sciascent/control-center") and await p.evaluate("!!document.querySelector('#dlg[open]')"): t = p
                if t: break
                await asyncio.sleep(.2)
            ok("a picture from Send to opens Import in the window that is there", t is not None and len(win()) == 1, [p.url for p in win()]); got = await until(t, "!!document.querySelector('.im-kinds .best[data-as=paper]')&&document.querySelector('#dlgBody').innerText.includes('10.1021/acscatal.0c05019')", 40000) if t else False
            ok("and the paper in it is found on the computer", got, (await t.inner_text("#dlgBody"))[:200] if t else ""); await pg.keyboard.press("Escape"); await pg.wait_for_timeout(600)
            # windows
            async def at(p, name): return await wait(lambda: name in p.url, 8000)
            D.again("--open=lab-notebook"); ok("a suite from the taskbar opens in the window that is there", await at(pg, "lab-notebook") and len(win()) == 1, [p.url for p in win()]); D.again("--open=lab-notebook"); await asyncio.sleep(1); ok("and stays there", len(win()) == 1 and "lab-notebook" in pg.url)
            await pg.wait_for_timeout(1500); f0 = next(f for f in pg.frames if f.parent_frame); await f0.click("#fab"); await f0.click("#pickEntry"); await pg.wait_for_timeout(600); await f0.evaluate("(()=>{const t=document.querySelector('dialog[open] textarea');t.value='half a sentence';t.dispatchEvent(new Event('input',{bubbles:true}))})()")
            D.again("--open=paper-kit"); await wait(lambda: len(win()) == 2, 6000); two = next((p for p in win() if "paper-kit" in p.url), None); ok("while something is being written it gets a second window, and nothing typed is lost", two is not None and "lab-notebook" in pg.url and await f0.evaluate("document.querySelector('dialog[open] textarea').value") == "half a sentence", [p.url for p in win()])
            if two: await two.close()
            await f0.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())"); D.again("--open=control-center"); await at(pg, "control-center"); await pg.wait_for_timeout(1500); ok("and Main comes back to the same window", len(win()) == 1 and "control-center" in pg.url, [p.url for p in win()])
            await pg.evaluate("window.open('lab-notebook.html','_blank')"); await wait(lambda: len(win()) == 2); nb = next((p for p in win() if "lab-notebook" in p.url), None); ok("a second window, when one asks for it", nb is not None and len(win()) == 2)
            await nb.wait_for_timeout(1200); await pg.evaluate("()=>{const d=JSON.parse(localStorage.getItem('researchlog.v1'));d.entries.push({id:'w1',added:Date.now(),updated:Date.now(),date:'2026-12-20',kind:'note',proj:'',text:'From the other window',pin:true});localStorage.setItem('researchlog.v1',JSON.stringify(d))}")
            ok("two windows show the same data", await until(nb, "(()=>{const f=[...document.querySelectorAll('iframe')].find(f=>f.classList.contains('on'));f.contentDocument.querySelectorAll('.ghd[aria-expanded=false]').forEach(x=>x.click());return f.contentDocument.body.innerText.includes('From the other window')})()", 9000))
            n = len(win()); await pg.evaluate("window.open('https://example.org/','_blank')"); await pg.evaluate("()=>{const a=document.createElement('a');a.href='https://example.org/x';document.body.append(a);a.click()}"); await pg.wait_for_timeout(500); ok("a web address never opens inside the program", len(win()) == n and pg.url.startswith("app:"), pg.url)
            await pg.evaluate("location.href='paper-kit.html#plots'"); await pg.wait_for_timeout(1500); b = await pg.evaluate("SuitesDesktop.canGoBack()"); await pg.click("[data-db=back]"); await pg.wait_for_timeout(1500); ok("Back leads to the page before", b and "control-center" in pg.url, pg.url)
            r = await pg.evaluate("[SuiteRemind.can(),SuitesDesktop.arch,SuiteRemind.save({on:true}).on,(SuitesDesktop.remind([{id:'later',at:Date.now()+36e5,title:'x'}]),1)]"); ok("the computer can remind", r[0] is True and r[1] in ("x64", "arm64") and r[2] is True, r)
            # camera and 3D
            fr = lambda p: next(f for f in p.frames if f.parent_frame)
            await fr(nb).click("#fab"); await fr(nb).click("#pickEntry"); await nb.wait_for_timeout(700); cam = await fr(nb).evaluate("(()=>{const b=document.querySelector('dialog[open] [data-pa=cam]');return !!b&&!b.hidden})()"); ph = 0
            if cam: await fr(nb).click("dialog[open] [data-pa=cam]"); await fr(nb).wait_for_selector(".ph-shot:not([disabled])"); await nb.wait_for_timeout(500); await fr(nb).click(".ph-shot"); await fr(nb).wait_for_selector("#dlg .ph-row [data-ph]"); ph = await fr(nb).evaluate("document.querySelectorAll('#dlg .ph-row [data-ph]').length")
            ok("a photo with the computer's camera", cam and ph == 1, [cam, ph]); await fr(nb).evaluate("document.querySelector('#dlg').close()")
            pdb = Path(a.pdb).read_text(); await pg.evaluate("t=>SuiteStructures.keep({name:'1HVR',text:t})", pdb); sid = await pg.evaluate("SuiteStructures.lib().items.find(x=>x.name==='1HVR').id"); await pg.evaluate(f"SuiteLink.go('viewer',{{load:'kept:{sid}'}})"); await pg.wait_for_timeout(6000)
            r = await fr(pg).evaluate("(()=>{const c=[...document.querySelectorAll('canvas')].sort((a,b)=>b.width-a.width)[0];return c?[c.width,document.body.innerText.includes('1,890 atoms')]:null})()"); px = Image.open(io.BytesIO(await pg.screenshot())).convert("RGB").resize((124, 86)); hues = {tuple(v // 64 for v in c) for n, c in px.getcolors(20000)}; ok("structures are drawn", r and r[0] > 300 and r[1] and len(hues) > 12, [r, len(hues)]); await pg.screenshot(path=str(Path(a.shots) / "desk-viewer.png")) if a.shots else None

            # the same data as a phone
            hub = Hub(tmp + "/hub"); b2 = await pw.chromium.launch(executable_path=os.environ.get("CHROME") or None); ph = Phone(b2, tmp, hub, "phone", a.site); phones.append(ph); p1 = await ph.open(seed, bypass_csp=True); await connect(p1, ALL); await until(p1, "GH.state()&&GH.state().sync.at>0&&!GHB", 30000)
            async def gh(route):
                q = route.request; h = await q.all_headers(); code, head, body = await asyncio.get_event_loop().run_in_executor(None, hub.answer, q.method, q.url, h, q.post_data_buffer); await route.fulfill(status=code, headers=head, body=body)
            await nb.close(); await pg.evaluate("location.href='control-center.html#backup'"); await pg.wait_for_timeout(1500); await pg.evaluate("()=>{const k=localStorage.getItem('suite.apps');localStorage.clear();localStorage.setItem('suite.apps',k)}"); await pg.reload(); await pg.wait_for_timeout(1000)
            await pg.route("https://api.github.com/**", gh); await connect(pg, ALL); await pg.wait_for_timeout(400); await pg.click('#dlgBody button[type="submit"]'); await until(pg, "GH.state().sync.at>0&&!GHB", 40000)
            ok("connected, it has what the phone has", len(json.loads(await pg.evaluate("localStorage.getItem('researchlog.v1')"))["entries"]) == len(json.loads(await p1.evaluate("localStorage.getItem('researchlog.v1')"))["entries"]) and await until(pg, "document.querySelector('.db-s').innerText.startsWith('In step')", 8000))
            await pg.screenshot(path=str(Path(a.shots) / "desk-sync.png")) if a.shots else None
            await pg.evaluate("mutate(A.deadlines,'deadlines.v1',{items:[]},d=>{d.items.push({id:'pc1',title:'Written on the computer',date:'2027-03-01',kind:'other',added:Date.now(),updated:Date.now()})})")
            # closing: the change goes out before the program ends
            n = len(hub.git(FULL, "rev-list", "main").split()); k = (D.d / "data/keep.json").read_text()
            os.kill(int(D.main()), signal.SIGTERM)                 # what the system does to a program that is asked to end; its windows are closed like with the button
            ok("closing the window sends what is new, writes the backup and ends the program", await wait(lambda: not D.running(), 25000) and len(hub.git(FULL, "rev-list", "main").split()) > n and "Written on the computer" in hub.text(FULL, "Sync/lab-notebook/deadline-tracker.json"), [D.running()])
            await p1.evaluate("GH.sync(true)"); ok("and the phone gets it", "Written on the computer" in await p1.evaluate("localStorage.getItem('deadlines.v1')")); await b2.close()
            pg = await D.start(pw); ok("the next start finds everything as it was", "Written on the computer" in (await pg.evaluate("localStorage.getItem('deadlines.v1')") or "") and await pg.evaluate("GH.state().sync.on") and (await pg.evaluate("fetch('/api/keep?name=github').then(r=>r.json())"))["value"] == ALL)
            ok("no script errors", not D.errs, D.errs[:4])
        finally:
            D.stop(); [x.stop() for x in phones]; await asyncio.sleep(.5); shutil.copy(D.d / "log.txt", "/tmp/desk-log.txt"); shutil.rmtree(tmp, ignore_errors=True)
    print("all good" if not BAD[0] else f"{BAD[0]} failed"); sys.exit(bool(BAD[0]))


if __name__ == "__main__":
    R = Path(__file__).resolve().parent.parent
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--electron", type=Path, required=True, help="the electron program for this system")
    ap.add_argument("--app", type=Path, default=R / "build/desktop/app", help="folder from desktop/stage.py (default %(default)s)")
    ap.add_argument("--site", default=str(R / "dist/site"), help="the built pages, for the phone (default %(default)s)")
    ap.add_argument("--user", default="", help="run the program as this user")
    ap.add_argument("--seed", default=str(R / "out/seed.json"), help="demo data from tools/seed.py (default %(default)s)")
    ap.add_argument("--pdb", default=str(R / "tools/data/1HVR.pdb"), help="a structure to draw (default %(default)s)")
    ap.add_argument("--shots", default="", help="folder for two screenshots")
    asyncio.run(main(ap.parse_args()))
