import os
import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        ctx=await b.new_context(viewport={"width":412,"height":915},device_scale_factor=1)
        await ctx.add_init_script("try{if(window.top===window&&!sessionStorage.s){localStorage.clear();localStorage.setItem('suite.apps',JSON.stringify({off:{jobs:1,scripts:1,bench:1,commands:1,qmmm:1},at:1}));sessionStorage.s=1}}catch(e){}")
        pg=await ctx.new_page()
        await pg.goto("http://127.0.0.1:8765/hpc-workbench.html#assays"); await pg.wait_for_timeout(1200)
        fr=[f for f in pg.frames if await f.evaluate("document.title")=="Assays"][0]
        await fr.evaluate("window.__assay.newAssay('mm',window.__assay.EXAMPLES.mm)")
        await pg.wait_for_timeout(500); await pg.screenshot(path="out/assay1.png")
        await fr.evaluate("document.querySelector('#asDlg .sheet').parentElement.scrollTop=700"); await pg.wait_for_timeout(200)
        await pg.screenshot(path="out/assay2.png")
        await fr.evaluate("document.querySelector('#asDlg').close();window.__assay.newAssay('linear',window.__assay.EXAMPLES.linear)")
        await pg.wait_for_timeout(300)
        await fr.evaluate("document.querySelector('#asDlg').scrollTop=1500"); await pg.wait_for_timeout(200)
        await pg.screenshot(path="out/assay3.png")
        await b.close()
asyncio.run(main())
