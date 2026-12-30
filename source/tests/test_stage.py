"""Turning, moving and centring a structure: with fingers on a phone, and with mouse and keys on a computer, in the viewer and in QM/MM.

  python tools/serve.py --root dist/site --port 8765 &
  python tests/test_stage.py

What is moved must follow the hand, pixel by pixel; what is between two fingers must stay between them; what was centred must be in the
middle and stay there while it turns; and none of it may change what is picked, or the QM region.
"""
import asyncio, math, os, sys
from pathlib import Path
from playwright.async_api import async_playwright

BASE = os.environ.get("BASE", "http://127.0.0.1:8765/")
PDB = (Path(__file__).resolve().parents[1] / "tools" / "data" / "1HVR.pdb").read_text()
ATOMS = [l for l in PDB.splitlines() if l.startswith(("ATOM", "HETATM"))]
at = lambda c, n, a: next(i for i, l in enumerate(ATOMS) if l[21] == c and int(l[22:26]) == n and l[12:16].strip() == a)
bad = 0


def ok(what, good, more=""):
    global bad
    bad += not good
    print("ok  " if good else "FAIL", what, "" if good else more, flush=True)


near = lambda a, b, d=2.5: all(abs(x - y) <= d for x, y in zip(a, b))
#                    the atom on the screen, its depth, the middle, how it is turned and how far away it is
SEE = """i=>{const v=__stage.viewer, s=__stage, a=i==null?null:s.M.atoms[i], q=x=>{const p=v.modelToScreen([x])[0]; return [p.x-scrollX,p.y-scrollY]}, w=v.getView(), m=v.modelGroup.position, f=document.querySelector('.mtop').getBoundingClientRect().bottom,
  low=Math.min(...[...document.querySelectorAll('.mtools,.mbar:not([hidden])')].map(e=>e.getBoundingClientRect().top)); return {at:a?q(a):null,mid:q({x:-m.x,y:-m.y,z:-m.z}),to:a?Math.hypot(a.x+m.x,a.y+m.y,a.z+m.z):0,turn:w.slice(4,8),far:v.CAMERA_Z-w[3],free:[f,low],W:innerWidth}}"""
same = lambda a, b: abs(abs(sum(x * y for x, y in zip(a, b))) - 1) < 1e-6


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path=os.environ.get("CHROME") or None, args=["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"])

        async def page(**k):
            c = await b.new_context(service_workers="block", **k); p = await c.new_page(); p.errs = []; p.cd = await c.new_cdp_session(p)
            p.on("pageerror", lambda e: p.errs.append(str(e)[:300])); p.on("dialog", lambda d: asyncio.ensure_future(d.accept(d.default_value or "")))
            await p.goto(BASE + "index.html"); await p.evaluate("localStorage.setItem('suite.apps','{\"off\":{},\"at\":1}')"); return p

        async def app(p, a, title):
            await p.goto("about:blank"); await p.goto(BASE + "structure-studio.html#" + a)
            for _ in range(80):
                for f in p.frames:
                    try:
                        if await f.title() == title and await f.evaluate("!!window.__stage"): return f
                    except Exception: pass
                await p.wait_for_timeout(100)
            raise SystemExit("did not open: " + title)

        POP = "[...document.querySelectorAll('.lk-pop button')].map(b=>b.textContent.trim())"
        picks = "document.querySelector('#bar').hidden?'':document.querySelector('#bar b').textContent"

        # ---------------------------------------------------------------- a phone
        p = await page(viewport={"width": 412, "height": 915}, has_touch=True, is_mobile=True); f = await app(p, "viewer", "Structure viewer")

        async def touch(kind, *pts, wait=25):
            await p.cd.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": x, "y": y, "id": n} for n, (x, y) in enumerate(pts)]}); await p.wait_for_timeout(wait)

        async def drag(a, z, n=8):
            """fingers from the places in a to those in z"""
            await touch("touchStart", *a)
            for k in range(1, n + 1): await touch("touchMove", *[(x + (u - x) * k / n, y + (w - y) * k / n) for (x, y), (u, w) in zip(a, z)])
            await p.wait_for_timeout(60)

        async def tap(x, y, times=1):
            """as fast as a finger is, without waiting for the page to be done with the first tap"""
            send = lambda kind, pts: asyncio.ensure_future(p.cd.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": pts})); out = []
            for k in range(times): out.append(send("touchStart", [{"x": x, "y": y, "id": 0}])); await asyncio.sleep(.04); out.append(send("touchEnd", [])); await asyncio.sleep(.09)
            await asyncio.gather(*out); await p.wait_for_timeout(700)

        await f.evaluate("t=>__viewer.load(t,'1HVR.pdb','pdb')", PDB); await p.wait_for_timeout(700)
        ok("the first structure comes with a word on how to move it", "Two fingers move it" in await f.evaluate("document.querySelector('#toast').textContent"))
        see = lambda i=None: f.evaluate(SEE, i)
        k = at("A", 25, "CA"); s0 = await see(k); await drag([(120, 400)], [(260, 470)]); await touch("touchEnd"); s1 = await see(k)
        ok("one finger turns it, around the middle", not same(s0["turn"], s1["turn"]) and near(s0["mid"], s1["mid"], .5) and abs(s0["to"] - s1["to"]) < 1e-3 and abs(s0["far"] - s1["far"]) < 1e-6, (s0, s1))
        i = await f.evaluate("()=>{const m=__stage.viewer.modelGroup.position; let b=-1,d=1e9; __stage.M.atoms.forEach((a,i)=>{const q=Math.hypot(a.x+m.x,a.y+m.y,a.z+m.z); if(q<d){d=q;b=i}}); return b}")
        s0 = await see(i); await drag([(150, 400), (250, 420)], [(210, 310), (310, 330)]); await touch("touchEnd"); s1 = await see(i)
        ok("two fingers move it, as far as they go", near([s1["at"][0] - s0["at"][0], s1["at"][1] - s0["at"][1]], (60, -90), 4) and same(s0["turn"], s1["turn"]) and abs(s0["far"] / s1["far"] - 1) < .01, (s0, s1))
        s0 = s1; x, y = s0["at"]; await drag([(x - 40, y), (x + 40, y)], [(x - 40 - 80, y + 50), (x + 40 + 80, y + 50)]); await touch("touchEnd"); s1 = await see(i)
        ok("apart, they bring it nearer: three times as wide, three times as near", abs(s0["far"] / s1["far"] - 3) < .05, s0["far"] / s1["far"])
        ok("and what is between them stays between them", near(s1["at"], (x, y + 50), 8), (s1["at"], (x, y + 50)))
        s0 = s1; await drag([(150, 400), (260, 400)], [(150, 405), (260, 405)]); await touch("touchEnd", wait=0); s1 = await see(i); await drag([(150, 400), (260, 400)], [(170, 400), (280, 400)]); s2 = await see(i)
        await p.cd.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": [{"x": 170, "y": 400, "id": 0}]}); await touch("touchMove", (176, 404)); await p.wait_for_timeout(60); s3 = await see(i); await touch("touchEnd")
        ok("the last finger may tremble as it leaves", same(s2["turn"], s3["turn"]) and near(s2["at"], s3["at"], .5), (s2, s3))
        await f.evaluate("__stage.look(null,0)"); await f.click('[data-sheet="p-look"]'); await f.click('[data-p="pocket"]'); await f.click("#p-look [data-shut]"); await p.wait_for_timeout(800)
        hit = lambda i, reach=26: f.evaluate("([i,r])=>{const s=__stage,p=s.viewer.modelToScreen([s.M.atoms[i]])[0]; return s.at(p.x-scrollX,p.y-scrollY,r)}", [i, reach])      # which atom is in front there
        a, c = await hit(at("A", 25, "OD1")), await hit(at("B", 25, "OD1")); s0 = await see(a); await tap(*s0["at"]); c = await hit(c); was = await f.evaluate(picks); s0 = await see(c); await tap(*s0["at"], times=2); s1 = await see(c)
        ok("two taps put an atom in the middle, no nearer", s1["to"] < .01 and s0["to"] > .5 and abs(s0["far"] - s1["far"]) < 1e-6 and same(s0["turn"], s1["turn"]) and near(s1["at"], s1["mid"], 1), (s0, s1))
        ok("the middle is in the middle of what no glass covers", abs(s1["mid"][0] - s1["W"] / 2) < 6 and s1["free"][0] < s1["mid"][1] < s1["free"][1], s1)
        ok("and what was picked stays picked, nothing more", was == "ASP 25 A" and await f.evaluate(picks) == was, (was, await f.evaluate(picks)))
        await drag([(120, 400)], [(300, 330)]); await touch("touchEnd"); s2 = await see(c); ok("it then turns around that atom", near(s1["at"], s2["at"], 1) and not same(s1["turn"], s2["turn"]), (s1, s2))
        spot = await f.evaluate("()=>{for(const [x,y] of [[20,120],[392,120],[20,560],[392,560],[20,300],[392,300]]) if(__stage.at(x,y,40)<0) return [x,y]}")
        if spot: await tap(*spot, times=2); s3 = await see(c); ok("two taps beside it show all of it, with the same picks", s3["far"] > s2["far"] * 1.3 and await f.evaluate(picks) == was, (s2["far"], s3["far"], await f.evaluate(picks)))
        else: await f.evaluate("__stage.look(null,0)")
        a = await hit(a); s0 = await see(a); await touch("touchStart", tuple(s0["at"]), wait=620); await touch("touchEnd", wait=450); L = await f.evaluate(POP); ok("holding an atom offers to centre it", any(x.startswith("Centre here") for x in L), L)
        await f.click('.lk-pop button:has-text("Centre here")'); await p.wait_for_timeout(500); s1 = await see(a); ok("and does", s1["to"] < .01, s1)
        await f.click("#moreBtn"); await f.click('dialog[open] >> text="Move instead of turning"'); await p.wait_for_timeout(200); s0 = await see(a); await drag([(200, 400)], [(140, 450)]); await touch("touchEnd"); s1 = await see(a)
        ok("one finger can move it, if you say so", near([s1["at"][0] - s0["at"][0], s1["at"][1] - s0["at"][1]], (-60, 50), 14) and same(s0["turn"], s1["turn"]) and await f.is_visible("#handBtn"), (s0["at"], s1["at"]))
        await f.click("#handBtn"); s0 = await see(a); await drag([(200, 400)], [(140, 450)]); await touch("touchEnd"); s1 = await see(a); ok("and turns it again after a tap on the sign", not same(s0["turn"], s1["turn"]) and not await f.is_visible("#handBtn"))
        await tap(*(await see(a))["at"]) if await f.evaluate(picks) == "" else None; await f.click("#centreBtn"); await p.wait_for_timeout(600); s1 = await see(a); ok("the button at the top goes to what is picked", s1["to"] < 12, s1["to"])
        await f.click("#moreBtn"); await f.click('dialog[open] >> text="How to turn, move and centre"'); await p.wait_for_timeout(300); t = await f.evaluate("document.querySelector('#p-hand.open').innerText"); ok("and the menu says how all of it goes", "Two fingers" in t and "Tap an atom twice" in t, t); await p.screenshot(path="out/stage-help.png"); await f.click("#p-hand [data-shut]")
        await p.wait_for_timeout(300); await p.screenshot(path="out/stage-phone.png")

        f = await app(p, "qmmm", "QM/MM"); await f.evaluate("t=>__qm.load(t,'1HVR.pdb','pdb')", PDB); await p.wait_for_timeout(700); region = lambda: f.evaluate("__qm.S.region().map(r=>r.id+' '+r.mode)")
        await f.evaluate("()=>{const r=__qm.S.residues.find(r=>r.chain==='A'&&r.resi===25); __qm.act('in',r.id); __qm.act('go',r.id)}"); await p.wait_for_timeout(600); r0 = await region(); c = at("A", 27, "CA"); c = await f.evaluate("i=>{const s=__stage; for(let k=0;k<s.M.n;k++){const p=s.viewer.modelToScreen([s.M.atoms[k]])[0], r=s.M.residues[s.M.resOf[k]]; if(!(r.chain==='A'&&r.resi===25)&&p.x>60&&p.x<350&&p.y>150&&p.y<600&&s.at(p.x,p.y)===k) return k} return -1}", c)
        s0 = await see(c); await tap(*s0["at"], times=2); s1 = await see(c); ok("QM/MM: two taps centre an atom and leave the region as it was", s1["to"] < .01 and await region() == r0 and len(r0) == 1, (s1["to"], r0, await region()))
        ok("one tap still takes a residue in", (await tap(*s1["at"])) or len(await region()) == 2, await region()); await p.wait_for_timeout(200)
        s0 = await see(c); await drag([(150, 400), (250, 420)], [(110, 460), (210, 480)]); await touch("touchEnd"); s1 = await see(c); ok("two fingers move it here too", near([s1["at"][0] - s0["at"][0], s1["at"][1] - s0["at"][1]], (-40, 60), 6), (s0["at"], s1["at"])); ok("no script errors on the phone", not p.errs, p.errs[:3])

        # ---------------------------------------------------------------- a computer
        p = await page(viewport={"width": 1280, "height": 800}); f = await app(p, "viewer", "Structure viewer"); await f.evaluate("t=>__viewer.load(t,'1HVR.pdb','pdb')", PDB); await p.wait_for_timeout(700)
        ok("a computer is told about the mouse", "right button" in await f.evaluate("document.querySelector('#toast').textContent"))
        await f.click('[data-sheet="p-look"]'); await f.click('[data-p="pocket"]'); await f.click("#p-look [data-shut]"); await p.wait_for_timeout(800); off = await f.evaluate("()=>{const r=frameElement?frameElement.getBoundingClientRect():{left:0,top:0}; return [r.left,r.top]}")

        async def mouse(a, z, button="left", key=None):
            a, z = [(x + off[0], y + off[1]) for x, y in (a, z)]; await p.mouse.move(*a)
            if key: await p.keyboard.down(key)
            await p.mouse.down(button=button); await p.mouse.move(*[(q + w) / 2 for q, w in zip(a, z)], steps=5); await p.mouse.move(*z, steps=5); await p.wait_for_timeout(60); await p.mouse.up(button=button)
            if key: await p.keyboard.up(key)
            await p.wait_for_timeout(150)

        c = at("B", 25, "OD1"); await f.evaluate("i=>__stage.centre(i,0)", c); s0 = await see(c); await mouse((500, 300), (640, 380)); s1 = await see(c); ok("the left button turns it", not same(s0["turn"], s1["turn"]) and near(s0["at"], s1["at"], .5), (s0, s1))
        for name, k in (("the right button", dict(button="right")), ("the middle button", dict(button="middle")), ("Shift and the left button", dict(key="Shift")), ("Ctrl and the left button", dict(key="Control"))):
            await f.evaluate("i=>__stage.centre(i,0)", c); s0 = await see(c); await mouse((600, 300), (480, 390), **k); s1 = await see(c)
            ok(name + " moves it, as far as the mouse goes", near([s1["at"][0] - s0["at"][0], s1["at"][1] - s0["at"][1]], (-120, 90), 3) and same(s0["turn"], s1["turn"]) and await f.query_selector(".lk-pop") is None and await f.evaluate(picks) == "", (s0["at"], s1["at"], await f.evaluate(POP)))
        s0 = await see(c); await mouse((300, 300), (1500, 300), button="right"); s1 = await see(c); s2 = await see(c); await p.mouse.move(600, 500); await p.wait_for_timeout(100); s3 = await see(c); ok("let go outside the window, it stays where it is", s1["at"] == s3["at"], (s1["at"], s3["at"]))
        await f.evaluate("i=>__stage.centre(i,0)", c); a = await hit(at("A", 25, "OD1"), 14); s0 = await see(a); X = [q + w for q, w in zip(s0["at"], off)]; await p.mouse.click(*X, button="right"); await p.wait_for_timeout(300); L = await f.evaluate(POP); ok("a click of the right button still asks what to do", any(x.startswith("Centre here") for x in L), L); await p.keyboard.press("Escape"); await p.wait_for_timeout(200)
        await p.mouse.move(*X); M = [asyncio.ensure_future(p.cd.send("Input.dispatchMouseEvent", {"type": "mouse" + kind, "x": X[0], "y": X[1], "button": "left", "buttons": int(kind == "Pressed"), "clickCount": n})) for n in (1, 2) for kind in ("Pressed", "Released")]; await asyncio.gather(*M); await p.wait_for_timeout(700); s1 = await see(a); ok("a double click puts the atom in the middle and picks nothing", s1["to"] < .01 and abs(s0["far"] - s1["far"]) < 1e-6 and await f.evaluate(picks) == "", (s1, await f.evaluate(picks)))
        c = await hit(c, 16); s0 = await see(c); await p.mouse.click(*[q + w for q, w in zip(s0["at"], off)], button="middle"); s1 = None
        for _ in range(30):  # the glide takes .28 s, and longer where the pictures are drawn without a graphics card
            await p.wait_for_timeout(120); s1 = await see(c)
            if s1["to"] < .01: break
        ok("so does a click of the middle button", s1["to"] < .01, s1)
        # Windows sends the menu event when the button comes up, not when it goes down as here
        WIN = """([x,y,dx])=>{const b=document.querySelector('#stage canvas'), E=(t,k,x,y,o)=>b.dispatchEvent(new (t==='contextmenu'?PointerEvent:PointerEvent)(t,{bubbles:true,cancelable:true,composed:true,pointerId:1,isPrimary:true,pointerType:'mouse',button:k,clientX:x,clientY:y,...o}));
          E('pointerdown',2,x,y,{buttons:2}); for(let i=1;i<=6&&dx;i++) E('pointermove',-1,x+dx*i/6,y,{buttons:2}); E('pointerup',2,x+dx,y,{buttons:0}); E('contextmenu',2,x+dx,y,{buttons:0}); return document.querySelectorAll('.lk-pop button').length}"""
        s0 = await see(c); n = await f.evaluate(WIN, [500, 300, 90]); await p.wait_for_timeout(100); s1 = await see(c); ok("in the order of Windows: a move opens no menu", n == 0 and near([s1["at"][0] - s0["at"][0], s1["at"][1] - s0["at"][1]], (90, 0), 2), (n, s0["at"], s1["at"]))
        await p.wait_for_timeout(500); ok("and a click does", await f.evaluate(WIN, [500, 300, 0]) > 2); await p.keyboard.press("Escape"); await p.wait_for_timeout(200); await f.evaluate("i=>__stage.centre(i,0)", c)
        await p.mouse.move(640, 400); s0 = await see(c); await p.mouse.wheel(0, 200); await p.wait_for_timeout(150); s1 = await see(c); await p.mouse.wheel(0, -200); await p.wait_for_timeout(150); s2 = await see(c); ok("the wheel changes the distance, and back", s1["far"] < s0["far"] * .85 and abs(s2["far"] / s0["far"] - 1) < .01 and near(s0["at"], s1["at"], .5), (s0["far"], s1["far"], s2["far"]))
        await f.click('[data-sheet="p-select"]'); await f.click("#selIn"); await p.keyboard.type("c"); ok("letters in a field are letters", await f.input_value("#selIn") == "c"); await f.fill("#selIn", ""); await f.click("#p-select [data-shut]"); await p.wait_for_timeout(200)
        s0 = await see(c); await p.mouse.click(60 + off[0], 200 + off[1]); await p.wait_for_timeout(350); await p.keyboard.press("ArrowRight"); await p.keyboard.press("ArrowUp"); await p.wait_for_timeout(80); s1 = await see(c); ok("arrows move it", near([s1["at"][0] - s0["at"][0], s1["at"][1] - s0["at"][1]], (32, -32), 2), (s0["at"], s1["at"]))
        await p.keyboard.press("Shift+ArrowLeft"); await p.wait_for_timeout(80); s2 = await see(c); await p.keyboard.press("+"); await p.wait_for_timeout(80); s3 = await see(c); await p.keyboard.press("c"); await p.wait_for_timeout(600); s4 = await see(c); ok("with Shift they turn it, + is nearer, C shows all of it", not same(s1["turn"], s2["turn"]) and s3["far"] < s2["far"] and s4["far"] > s3["far"], (s2["far"], s3["far"], s4["far"]))
        await p.screenshot(path="out/stage-computer.png"); ok("no script errors on the computer", not p.errs, p.errs[:3]); await b.close()
    print("\nall good" if not bad else f"\n{bad} to look at"); sys.exit(bool(bad))


asyncio.run(main())
