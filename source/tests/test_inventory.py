import os
import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        ctx=await b.new_context(viewport={"width":412,"height":915},device_scale_factor=1)
        await ctx.add_init_script("try{if(window.top===window&&!sessionStorage.s){localStorage.clear();localStorage.setItem('suite.apps',JSON.stringify({off:{jobs:1,scripts:1,bench:1,commands:1,qmmm:1},at:1}));sessionStorage.s=1}}catch(e){}")
        pg=await ctx.new_page(); errs=[]
        pg.on("pageerror",lambda e:errs.append(str(e))); pg.on("console",lambda m: m.type=="error" and errs.append(m.text))
        await pg.goto("http://127.0.0.1:8765/hpc-workbench.html#inventory"); await pg.wait_for_timeout(1200)
        fr=[f for f in pg.frames if await f.evaluate("document.title")=="Inventory"][0]
        print("CAS checks:",await fr.evaluate("[window.__inv.casOk('288-32-4'),window.__inv.casOk('7647-14-5'),window.__inv.casOk('7647-14-6'),window.__inv.casOk('77-86-1')]"))
        # box
        await fr.click("#fab"); await fr.click("#addBox"); await fr.fill("#bName","Plasmids A"); await fr.click('#bPreset [data-p="9x9"]'); await fr.click('#bxForm button[type=submit]')
        await pg.wait_for_timeout(200)
        # item via box cell
        await fr.click('[data-box]'); await fr.click('[data-cell="C4"]'); await fr.click('[data-addat="C4"]')
        await fr.fill("#fName","pET-28a LipA S131A"); await fr.select_option("#fKind","plasmid"); await fr.fill("#fQty","40"); await fr.select_option("#fUnit","µL"); await fr.fill("#fMin","10")
        await fr.click('#itForm button[type=submit]'); await pg.wait_for_timeout(200)
        await fr.click('#boxDlg [data-close]'); await fr.click('[data-tab="items"]')
        # chemical with expiry and hazards
        await fr.click("#fab"); await fr.click("#addItem"); await fr.fill("#fName","Imidazole"); await fr.fill("#fCas","288-32-4"); await fr.fill("#fQty","120"); await fr.select_option("#fUnit","g")
        await fr.fill("#fMin","150"); await fr.fill("#fExp","2026-12-01"); await fr.click('[data-g="GHS05"]'); await fr.click('[data-g="GHS06"]'); await fr.click('[data-g="GHS08"]')
        await fr.click('#itForm button[type=submit]'); await pg.wait_for_timeout(200)
        await fr.click('.inv [data-act="use"]'); await fr.fill("#useAmt","20"); await fr.click('#useForm button[type=submit]'); await pg.wait_for_timeout(200)
        data=await fr.evaluate("JSON.parse(localStorage.getItem('inventory.v1'))")
        print([(i['name'],i['qty'],i.get('pos'),len(i['log'])) for i in data['items']])
        await pg.screenshot(path="out/inv-list.png")
        await fr.click('[data-tab="boxes"]'); await fr.click('[data-box]'); await pg.wait_for_timeout(200)
        await pg.screenshot(path="out/inv-box.png")
        print("errors:",errs); await b.close()
asyncio.run(main())
