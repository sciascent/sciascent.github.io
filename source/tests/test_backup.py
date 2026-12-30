"""Backups made from Main: encrypted when a passphrase is set, agreed with the suites,
and never switching a suite's own automatic backups off.

  python tests/test_backup.py [--base http://127.0.0.1:8765] [--backups /tmp/sciascent-backups]
"""
import argparse, asyncio, glob, json, os
from playwright.async_api import async_playwright

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("--base", default="http://127.0.0.1:8765")
ap.add_argument("--backups", default="/tmp/sciascent-backups")
ap.add_argument("--seed", default="out/seed.json")
a = ap.parse_args()
bad = []


def check(name, ok, extra=""):
    print(("ok   " if ok else "FAIL ") + name + (f"  ({extra})" if extra else ""))
    if not ok:
        bad.append(name)


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        ctx = await b.new_context()
        seed = json.load(open(a.seed))
        await ctx.add_init_script("try{if(window.top===window&&!sessionStorage.s){localStorage.clear();const s=%s;for(const k in s)localStorage.setItem(k,typeof s[k]==='string'?s[k]:JSON.stringify(s[k]));sessionStorage.s=1}}catch(e){}" % json.dumps(seed))
        for f in glob.glob(a.backups + "/*"):
            os.remove(f)
        pg = await ctx.new_page()
        await pg.goto(a.base + "/control-center.html#backup"); await pg.wait_for_timeout(1200)
        await pg.evaluate("window.SuiteLock.enable('correct horse battery')")
        await pg.evaluate("sweep(true)"); await pg.wait_for_timeout(500)
        files = glob.glob(a.backups + "/*.json")
        fmts = {os.path.basename(f): json.load(open(f)).get("format") for f in files}
        check("Main writes files", len(files) > 10, f"{len(files)} files")
        plain = [f for f, v in fmts.items() if v != "suite-backup-sealed"]
        check("every file is encrypted when a passphrase is set", not plain, f"plain: {len(plain)}")
        # the suites must see those backups as current
        r = await pg.evaluate("DATA_APPS.map(x=>bkState(x).k).filter(k=>k!=='none'&&k!=='ok').length")
        check("Main sees its own backups as current", r == 0, f"{r} not current")
        pg2 = await ctx.new_page()
        await pg2.goto(a.base + "/lab-notebook.html#log"); await pg2.wait_for_timeout(900)
        n0 = {f: os.path.getmtime(f) for f in files}
        await pg2.evaluate("window.suiteBackup.sweep(false)"); await pg2.wait_for_timeout(700)
        redone = [os.path.basename(f) for f in files if os.path.getmtime(f) != n0[f]]
        check("a suite does not repeat a backup Main just made", not redone, ", ".join(redone))
        # on Android the suites back up from the start; Main must not turn that off
        ctx3 = await b.new_context()
        await ctx3.add_init_script("window.SuitesAndroid={setBars(){},toast(){},copy(){return true},saveFile(){},version(){return 'test'}};" +
                                   "try{if(window.top===window&&!sessionStorage.s){localStorage.clear();const s=%s;for(const k in s)localStorage.setItem(k,typeof s[k]==='string'?s[k]:JSON.stringify(s[k]));for(const k of Object.keys(localStorage))if(/^suite\\..*\\.backup$/.test(k))localStorage.removeItem(k);sessionStorage.s=1}}catch(e){}" % json.dumps(seed))
        p3 = await ctx3.new_page()
        await p3.goto(a.base + "/control-center.html#backup"); await p3.wait_for_timeout(1200)
        await p3.evaluate("sweep(true)"); await p3.wait_for_timeout(400)
        on = await p3.evaluate("SUITES.filter(s=>!s.hidden).map(s=>suiteState(s.id).on)")
        check("suites keep automatic backups on in the Android app", all(on), str(on))
        await b.close()
    print("all good" if not bad else f"{len(bad)} failed")
    raise SystemExit(1 if bad else 0)

asyncio.run(main())
