"""Reporting a problem: the form, what it sends and what it does not, and the issue that comes out of it. The relay is the real one
(relay/worker.js) in front of a GitHub that exists only in memory (relay_stub.mjs), so nothing is sent anywhere.

  python tools/seed.py --out out/seed.json
  python tools/serve.py --root dist/site --port 8765 &
  python tests/test_report.py               # needs node; node relay/test.mjs tests the relay on its own
"""
import asyncio
import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import build  # noqa: E402

BASE, PORT, FAIL = os.environ.get("BASE", "http://127.0.0.1:8765"), 8797, []
SEED = json.loads((HERE / "out/seed.json").read_text())
TEXT = "The ribbon vanishes when I open a second file."


def check(ok, what, more=""):
    print("ok  " if ok else "FAIL", what, "" if ok else str(more)[:700], flush=True); ok or FAIL.append(what)


def hub(path="__issues", data=None):
    with urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{PORT}/{path}", data=None if data is None else json.dumps(data).encode())) as r:
        return json.loads(r.read())


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path=os.environ.get("CHROME") or None); sent, mode, ip = [], {"net": True, "slow": 0}, [0]

        async def relay(route):          # what Cloudflare does: the same request, with the address of the sender
            q = route.request
            if not mode["net"]: await route.abort(); return
            if mode["slow"]: await asyncio.sleep(mode["slow"])
            if q.method == "POST": sent.append(q)
            h = {k: v for k, v in (await q.all_headers()).items() if not k.startswith(":") and k not in ("host", "content-length", "accept-encoding")}; ip[0] += 1
            r = await route.fetch(url=f"http://127.0.0.1:{PORT}/", headers={**h, "x-test-ip": f"10.0.0.{ip[0]}"}); await route.fulfill(response=r)

        async def phone(extra=None, w=412, h=915, touch=True):
            c = await b.new_context(viewport={"width": w, "height": h}, reduced_motion="reduce", has_touch=touch, is_mobile=touch, permissions=["clipboard-read", "clipboard-write"])
            await c.add_init_script("try{if(window.top===window&&!localStorage.t0){localStorage.clear();const s=%s;for(const k in s)localStorage.setItem(k,typeof s[k]==='string'?s[k]:JSON.stringify(s[k]));localStorage.t0=1}}catch(e){}" % json.dumps({**SEED, **(extra or {})}))
            await c.route("**/*", lambda r: r.continue_() if r.request.url.startswith(("http://127", "data:", "blob:")) else r.abort()); await c.route(build.REPORTS + "/**", relay)
            p = await c.new_page(); p.errs = []; p.on("pageerror", lambda e: p.errs.append(str(e)[:300])); return p

        async def form(p, page="structure-studio.html#viewer"):
            await p.goto("about:blank"); await p.goto(f"{BASE}/{page}"); await p.wait_for_timeout(1300); await hold(p)

        async def hold(p):          # the menu of the Apps button, by a right-click; holding a finger on it opens the same
            await p.click("#nav .hub", button="right"); await p.click('.lk-pop button:has-text("Report a problem")'); await p.wait_for_selector(".lk-report")

        toast = "(document.querySelector('#sx-toast.on')||{}).innerText||''"

        # ---------------------------------------------------------------- from an app
        p = await phone(); await form(p)
        check(await p.eval_on_selector('.lk-report [data-f="app"]', "s=>s.options[s.selectedIndex].text") == "Structure viewer", "the form knows which app it was opened from")
        check(await p.eval_on_selector_all("dialog[open]", "L=>L.length") == 1, "its menu steps aside")
        await p.click(".lk-report [type=submit]"); check("a few words" in await p.inner_text(".lk-report [data-e]") and not sent, "an empty report is not sent")
        await p.fill(".lk-report textarea", TEXT); await p.fill('.lk-report [data-f="email"]', "ana(at)uni.pt"); await p.click(".lk-report [type=submit]")
        check("does not look right" in await p.inner_text(".lk-report [data-e]") and not sent, "a wrong address is not sent"); check(not sent, "nothing leaves before Send")
        await p.fill('.lk-report [data-f="email"]', "ana@uni.pt"); shown = await p.inner_text(".lk-report [data-pre]"); await p.click(".lk-report [type=submit]"); await p.wait_for_selector(".lk-report", state="detached")
        I = hub(); said = await p.evaluate(toast); check(len(I) == 1 and "number 1" in said, "Send makes one issue, and says its number", (len(I), said))
        body = json.loads(sent[0].post_data); check(set(body) == {"kind", "app", "text", "email", "details", "platform"} and body["details"] == shown, "what is sent is what the form showed, and nothing else", body)
        check(I[0]["title"] == "Structure viewer: " + TEXT and "`ana@uni.pt`" in I[0]["body"] and f"SciAscent {build.VERSION}" in I[0]["body"] and I[0]["labels"][0] == "bug", "the issue has the app, the text, the address and the version", I[0])
        head = await sent[0].all_headers(); check("cookie" not in head and "referer" not in head, "no cookie and no referrer", head)
        L = await p.evaluate("SuitePrivacy.log().filter(x=>x.svc==='reports')"); check(len(L) == 1 and L[0]["st"] == 201 and "ribbon" not in json.dumps(L), "it is in the log of requests, without its text", L)
        check(await p.evaluate("[localStorage['privacy.report'],localStorage['privacy.faults']].every(x=>x==null)"), "what was sent is not kept")

        # ---------------------------------------------------------------- errors of the scripts, without what people wrote
        f = next(x for x in p.frames if x != p.main_frame)
        await f.evaluate("""()=>{setTimeout(()=>JSON.parse('Secret enzyme results'),0);setTimeout(()=>document.querySelector('#my secret.name!'),20);Promise.reject(Object.assign(new TypeError('Offline mode is on'),{blocked:true}));Promise.reject(new DOMException('gone','AbortError'));setTimeout(()=>{null.atoms},40)}""")
        await p.wait_for_timeout(300); await hold(p); t = await p.inner_text(".lk-report [data-pre]")
        check(t.count("Error at") == 3 and "reading 'atoms'" in t and "ecret" not in t and "Offline" not in t and "gone" not in t, "errors of the app are in the details, quotations are not", t)
        await p.evaluate("()=>{const d=document.querySelector('.lk-report [data-f=more]');d.click()}"); await p.fill(".lk-report textarea", "Without the details, please."); await p.click('.lk-report [data-k="idea"]')
        check(not await p.is_visible(".lk-report [data-pre]"), "without the tick the details are gone"); await p.click(".lk-report [type=submit]"); await p.wait_for_selector(".lk-report", state="detached"); i = hub()[-1]
        check(i["labels"] == ["idea"] and "SciAscent" not in i["body"] and "Error" not in i["body"], "an idea without details has none", i); p.errs = [e for e in p.errs if not any(k in e for k in ("JSON", "querySelector", "atoms", "Offline", "gone"))]

        # ---------------------------------------------------------------- when it does not work, nothing written is lost
        n = len(hub()); mode["net"] = False; await form(p, "lab-notebook.html#log"); await p.fill(".lk-report textarea", "A report on the train, without a network."); await p.click(".lk-report [type=submit]"); await p.wait_for_selector(".lk-report [data-e]:not([hidden])")
        check("No connection" in await p.inner_text(".lk-report [data-e]") and await p.is_visible(".lk-report [data-copy]") and await p.inner_text(".lk-report [type=submit]") == "Send", "no network: it says so, and Send is ready again")
        await p.click(".lk-report [data-copy]"); await p.wait_for_timeout(150); clip = await p.evaluate("navigator.clipboard.readText()"); check("on the train" in clip and build.VERSION in clip and "Research log" in clip, "the text can be copied instead", clip)
        await p.click(".lk-report .btn[data-lx]"); await p.wait_for_timeout(200); await p.goto("about:blank"); mode["net"] = True; await form(p, "paper-kit.html#plots"); check("on the train" in await p.input_value(".lk-report textarea"), "it is still there the next time, in another suite")
        for how, k in (({"fail": 401}, "cannot be taken"), ({"fail": 0, "token": "other"}, "cannot be taken")):
            hub("__set", how); await p.click(".lk-report [type=submit]"); await p.wait_for_function("k=>document.querySelector('.lk-report [data-e]').innerText.includes(k)", arg=k)
        check(len(hub()) == n, "a relay whose token has ended says so in the form"); hub("__set", {"token": "good"}); mode["slow"] = .5
        await p.evaluate("()=>{const b=document.querySelector('.lk-report [type=submit]');b.click();b.click();b.form.requestSubmit()}"); await p.wait_for_selector(".lk-report", state="detached"); mode["slow"] = 0; check(len(hub()) == n + 1, "pressed three times, sent once", len(hub()) - n)

        # ---------------------------------------------------------------- the switches of the privacy settings
        for v, k in (({"offline": True, "off": {}, "log": True}, "Offline mode is on"), ({"offline": False, "off": {"reports": True}, "log": True}, "is switched off")):
            n = len(sent); await p.evaluate("v=>SuitePrivacy.save(v)", v); await form(p); await p.fill(".lk-report textarea", "This must not leave the device."); await p.click(".lk-report [type=submit]"); await p.wait_for_selector(".lk-report [data-e]:not([hidden])")
            check(k in await p.inner_text(".lk-report [data-e]") and len(sent) == n, f"{k}: nothing is sent", await p.inner_text(".lk-report [data-e]"))
        await p.evaluate("SuitePrivacy.save({offline:false,off:{},log:true})")

        # ---------------------------------------------------------------- Settings, on a computer
        q = await phone(w=1240, h=860, touch=False); await q.goto(f"{BASE}/control-center.html"); await q.wait_for_timeout(1200); await q.evaluate("openSettings()")
        row = await q.inner_text("#pvSvcs"); check("Problem reports" in row and "only when you press Send" in row, "it has its own switch in Settings, Privacy"); await q.click("#stReport"); await q.wait_for_selector(".lk-report")
        check(await q.eval_on_selector('.lk-report [data-f="app"]', "s=>s.options[s.selectedIndex].text") == "Main" and await q.evaluate("document.activeElement.tagName") == "TEXTAREA", "from Settings it is about Main, ready to write")
        await q.keyboard.type("The map jumps when I let go of a bubble."); await q.click(".lk-report [type=submit]"); await q.wait_for_selector(".lk-report", state="detached"); check(hub()[-1]["title"].startswith("Main: The map jumps") and await q.evaluate("document.querySelector('#dlg,dialog[open]')?.open"), "sent, and Settings is still open")
        await q.evaluate("localStorage.setItem('privacy.report','{\"text\":\"half written\"}')"); loose = await q.evaluate("LS.keys().filter(k=>!ownedByAny(k)&&!PRIVATE_KEYS.has(k))"); check(not any(k.startswith("privacy.") for k in loose), "neither the draft nor the errors go into a backup", loose)
        for w, h in ((320, 568), (412, 915), (820, 1180), (1240, 700)):
            s = await phone(w=w, h=h, touch=w < 1000); await form(s); await s.wait_for_timeout(300); r = await s.evaluate("(()=>{const d=document.querySelector('.lk-report'),r=d.getBoundingClientRect(),b=d.querySelector('[type=submit]');b.scrollIntoView();const q=b.getBoundingClientRect();return [d.scrollWidth<=d.clientWidth+1,r.left>=0&&r.right<=innerWidth+1,q.bottom<=innerHeight+1&&q.top>=0]})()"); check(all(r), f"it fits {w} x {h}", r); p.errs += s.errs; await s.context.close()
        check(not p.errs + q.errs, "no errors on the pages", p.errs + q.errs); await b.close()


if __name__ == "__main__":
    srv = subprocess.Popen(["node", str(HERE / "tests/relay_stub.mjs"), str(PORT)], stdout=subprocess.DEVNULL)
    try:
        time.sleep(1); asyncio.run(main())
    finally:
        srv.kill()
    print("FAILED: " + "; ".join(FAIL) if FAIL else "all good"); sys.exit(bool(FAIL))
