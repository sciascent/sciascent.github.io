import os
import asyncio, json, sys
from playwright.async_api import async_playwright
async def main(mode):
    seed=json.load(open('out/seed.json'))
    seed["suite.theme"]=json.dumps({"mode":mode,"palette":"cherenkov","v":2})
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        ctx=await b.new_context(viewport={"width":412,"height":915},device_scale_factor=1)
        await ctx.add_init_script("try{if(window.top===window&&!sessionStorage.s){const s=%s;for(const k in s)localStorage.setItem(k,s[k]);sessionStorage.s=1}}catch(e){}"%json.dumps(seed))
        pg=await ctx.new_page(); errs=[]; pg.on("pageerror",lambda e:errs.append(str(e)))
        await pg.goto("http://127.0.0.1:8765/control-center.html"); await pg.wait_for_timeout(1200)
        await pg.screenshot(path=f"out/cc-{mode}.png")
        await pg.click("#setBtn"); await pg.wait_for_timeout(400); await pg.screenshot(path=f"out/set1-{mode}.png")
        await pg.evaluate("document.querySelector('#dlg').scrollTop=1150"); await pg.wait_for_timeout(200); await pg.screenshot(path=f"out/set2-{mode}.png")
        await pg.click("#pvShow"); await pg.wait_for_timeout(300); await pg.screenshot(path=f"out/netlog-{mode}.png")
        await pg.goto("http://127.0.0.1:8765/lab-notebook.html#protocols"); await pg.wait_for_timeout(1000); await pg.screenshot(path=f"out/prot-{mode}.png")
        print("errors",errs); await b.close()
asyncio.run(main(sys.argv[1]))
