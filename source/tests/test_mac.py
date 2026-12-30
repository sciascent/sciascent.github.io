#!/usr/bin/env python3
"""What the computer app does only on a Mac, tried on Linux: a copy of its folder is told that this is a Mac before main.js starts. It shows that
the program behaves as main.js means it to (closing, quitting, files, menus); the Mac itself, its Dock and its permissions are not in it.

  python desktop/stage.py --mac
  python tests/test_mac.py --electron PATH/electron [--app build/desktop/app-mac] [--user NAME]
"""
import argparse
import asyncio
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from playwright.async_api import async_playwright

sys.path.insert(0, str(Path(__file__).parent))
from test_desktop import Desk  # noqa: E402
from test_github import BAD, ok, until  # noqa: E402

# the copy does what a file says and writes the answer to another one: things only the system can do to a program
HANDS = r"""
;(() => { const fs = require("fs"), d = process.env.HANDS; let n = 0; setInterval(async () => { const f = d + "/do" + n; if (!fs.existsSync(f)) return; const src = fs.readFileSync(f, "utf8"), i = n++;
  let r; try { r = await eval("(async()=>{" + src + "})()"); } catch (e) { r = "error: " + e.stack; } fs.writeFileSync(d + "/said" + i + ".part", JSON.stringify(r ?? null)); fs.renameSync(d + "/said" + i + ".part", d + "/said" + i); }, 60); })();
"""


def as_mac(app, to):
    """a copy of the program that takes this system for a Mac"""
    shutil.copytree(app, to); f = to / "main.js"; f.write_text('Object.defineProperty(process, "platform", { value: "darwin" });\n' + f.read_text(encoding="utf-8") + HANDS, encoding="utf-8"); return to


class Mac(Desk):
    def env(self): return {**super().env(), "HANDS": str(self.d / "hands")}

    async def do(self, src, wait=True):
        h = self.d / "hands"; i = len(list(h.glob("do*"))); (h / f"x{i}").write_text(src); os.rename(h / f"x{i}", h / f"do{i}")
        if not wait: return None
        for _ in range(200):
            if (h / f"said{i}").exists(): return json.loads((h / f"said{i}").read_text())
            await asyncio.sleep(.05)
        return "no answer"

    def alive(self): return self.p.poll() is None

    async def gone(self, s):
        t = time.time()
        while time.time() - t < s:
            if not self.alive(): return True
            await asyncio.sleep(.1)
        return False


async def main(a):
    tmp = tempfile.mkdtemp(prefix="sciascent-mac-"); os.chmod(tmp, 0o755); a.app = as_mac(a.app, Path(tmp) / "app")
    D = Mac(a, tmp + "/mac"); (D.d / "hands").mkdir(); subprocess.run(["chmod", "-R", "a+rwX", tmp])
    if a.user: subprocess.run(["chown", "-R", a.user, tmp])
    note = D.d / "note.txt"; note.write_text("Buy more NiNTA resin before Friday, lot 4471\n"); os.chmod(note, 0o644); titles = "windows().filter(w=>!w.leaving).length"
    async with async_playwright() as pw:
        try:
            pg = await D.start(pw); await pg.wait_for_selector("#deskBar")
            x = await pg.evaluate("()=>{const b=document.getElementById('deskBar'),q=b.querySelector('[data-db=back]');return {p:document.documentElement.dataset.desk,l:parseFloat(getComputedStyle(b).paddingLeft),r:parseFloat(getComputedStyle(b).paddingRight),back:q.title,x:q.getBoundingClientRect().left}}")
            ok("the strip leaves room for the three buttons on the left, and names the keys of a Mac", x["p"] == "darwin" and x["l"] >= 78 and x["x"] >= 78 and x["r"] < 20 and "\u2318[" in x["back"], x)
            if a.shot: await pg.screenshot(path=a.shot)
            m = await D.do("const L=[]; const go=(m,p)=>m.items.forEach(i=>{L.push(p+(i.label||i.role||'')+(i.accelerator?' '+i.accelerator:'')); if(i.submenu) go(i.submenu,p+i.label+'/')}); go(Menu.getApplicationMenu(),''); return L")
            ok("a menu of its own with About, Hide and Quit; Back is not on Option with an arrow", isinstance(m, list) and m[0] == "SciAscent" and any("About SciAscent" in i for i in m) and any("Hide SciAscent" in i for i in m) and any(i.startswith("Go/Back") and i.endswith("Cmd+[") for i in m) and not any("Alt+Left" in i for i in m), m)
            await pg.evaluate("()=>localStorage.setItem('researchlog.v1',JSON.stringify({entries:[{id:'m1',title:'From the Mac',body:'x',kind:'note',at:Date.now(),updated:Date.now()}]}))")
            await D.do("windows()[0].close()");
            for _ in range(100):
                if await D.do("return windows().length") == 0: break
                await asyncio.sleep(.1)
            ok("closing the last window does not end the program", D.alive() and await D.do("return windows().length") == 0)
            await D.do("app.emit('activate')"); await asyncio.sleep(2); ok("its icon in the Dock opens a window again", await D.do(f"return {titles}") == 1)
            await D.do(f"app.emit('open-file',{{preventDefault(){{}}}},{json.dumps(str(note))})"); await asyncio.sleep(2.5)
            urls = await D.do("return windows().map(w=>w.webContents.getURL())"); got = await D.do("return inbox.now()"); ok("a file dropped on the icon opens Import in the window that is there", len(urls) == 1 and ("NiNTA" in json.dumps(got) or "#import" in urls[0]), (urls, got))
            t = await D.do("return windows()[0].webContents.executeJavaScript(\"new Promise(r=>setTimeout(()=>r((document.querySelector('#imText')||{}).value||document.body.innerText.slice(0,200)),1500))\")"); ok("with what is in it", "NiNTA" in str(t), t)
            await D.do("windows()[0].close()")
            for _ in range(100):
                if await D.do("return windows().length") == 0: break
                await asyncio.sleep(.1)
            await D.do(f"app.emit('open-file',{{preventDefault(){{}}}},{json.dumps(str(note))})"); await asyncio.sleep(3); urls = await D.do("return windows().map(w=>w.webContents.getURL())"); ok("and also when no window is open", len(urls) == 1 and "control-center" in urls[0], urls)
            await D.do("await show('lab-notebook')"); await asyncio.sleep(2); ok("a suite from the menu of the icon in the Dock opens in the window that is there", await D.do("return windows().map(w=>w.webContents.getURL())") and await D.do(f"return {titles}") == 1 and "lab-notebook" in (await D.do("return windows()[0].webContents.getURL()")))
            await D.do("open(ORIGIN+'/lab-notebook.html'); open(ORIGIN+'/paper-kit.html')"); await asyncio.sleep(2.5); n = await D.do(f"return {titles}"); await D.do("windows()[0].setFullScreen(true)"); await asyncio.sleep(1)
            t = time.time(); await D.do("app.quit()", wait=False); end = await D.gone(14); ok(f"Quit ends it with {n} windows open, one of them full screen", n == 3 and end, f"{time.time() - t:.1f} s")
            ok("and the backups were written", any("research-log" in p.name for p in (D.d / "docs/SciAscent").glob("*.json")), [p.name for p in (D.d / "docs/SciAscent").glob("*")][:5])
            # the Mac itself is shut down: nobody is asked for a moment
            for p in (D.d / "hands").iterdir(): p.unlink()
            pg = await D.start(pw); await pg.evaluate("()=>{SuiteDesk.leaving(()=>new Promise(r=>setTimeout(r,60000)))}"); t = time.time(); await D.do("powerMonitor.emit('shutdown',{preventDefault(){}}); app.quit()", wait=False); end = await D.gone(6); ok("a Mac that is being shut down does not have to wait for it", end, f"{time.time() - t:.1f} s")
            for p in (D.d / "hands").iterdir(): p.unlink()
            pg = await D.start(pw); ok("the next start finds everything as it was", "From the Mac" in (await pg.evaluate("()=>localStorage.getItem('researchlog.v1')||''"))); await D.do("app.quit()", wait=False); await D.gone(10)
            ok("no script errors", not D.errs, D.errs[:4])
        finally:
            subprocess.run(["pkill", "-9", "-f", str(D.d)]); shutil.rmtree(tmp, ignore_errors=True)
    print("all good" if not BAD[0] else f"{BAD[0]} failed"); sys.exit(bool(BAD[0]))


if __name__ == "__main__":
    R = Path(__file__).resolve().parent.parent; ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--electron", required=True, type=Path); ap.add_argument("--app", type=Path, default=R / "build/desktop/app-mac"); ap.add_argument("--user", default=""); ap.add_argument("--shot", help="save a picture of the first window")
    asyncio.run(main(ap.parse_args()))
