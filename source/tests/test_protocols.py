import os
import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        ctx=await b.new_context(viewport={"width":412,"height":915},device_scale_factor=1)
        await ctx.add_init_script("try{if(window.top===window&&!sessionStorage.s){localStorage.clear();localStorage.setItem('suite.apps',JSON.stringify({off:{jobs:1,scripts:1,bench:1,commands:1,qmmm:1},at:1}));sessionStorage.s=1}}catch(e){}")
        pg=await ctx.new_page(); errs=[]
        pg.on("pageerror",lambda e:errs.append(str(e))); pg.on("console",lambda m: m.type=="error" and errs.append(m.text))
        await pg.goto("http://127.0.0.1:8765/lab-notebook.html#protocols"); await pg.wait_for_timeout(1200)
        f=[fr for fr in pg.frames if fr.name=="" and fr!=pg.main_frame]
        fr=None
        for x in pg.frames:
            try:
                if await x.evaluate("document.title")=="Protocols": fr=x
            except Exception: pass
        r=await fr.evaluate("""()=>{const P=window.__prot;return {d1:P.parseDur('1 h 30 min'),d2:P.parseDur('1:30'),d3:P.parseDur('overnight'),d4:P.parseDur('45'),
          i1:P.durIn('Incubate on ice for 30 min'),i2:P.durIn('Spin 5-10 min at 4 °C'),i3:P.durIn('Add 50 mM imidazole'),i4:P.durIn('Heat shock 42 °C, 45 s'),
          s:P.stepsFromText('1. Add 2 µL plasmid\\n2) On ice 30 min\\n- Heat shock 42 °C 30 s\\n2 µL water then mix').map(x=>[x.text,x.dur])}}""")
        print(json.dumps(r,ensure_ascii=False))
        # template -> save -> run
        await fr.click("#moreBtn"); await fr.click("#tplBtn"); await fr.click('[data-t="0"]'); await fr.click('#edForm button[type=submit]')
        await pg.wait_for_timeout(300)
        await fr.click('.prot [data-act="run"]'); await pg.wait_for_timeout(300)
        await fr.click('[data-start]'); await pg.wait_for_timeout(1300)
        dock=await fr.inner_text('#dock'); print("dock:",dock.replace("\n"," | "))
        await fr.click('[data-ck]'); await pg.wait_for_timeout(200)
        await fr.click('[data-sc="2"]')
        amt=await fr.inner_text('.reag .amt'); print("scaled first reagent:",amt)
        await pg.screenshot(path="out/prot-run.png")
        await fr.click('[data-x="finish"]'); await fr.click('#finForm button[type=submit]'); await pg.wait_for_timeout(400)
        log=await fr.evaluate("JSON.parse(localStorage.getItem('researchlog.v1')).entries.map(e=>[e.kind,e.text.slice(0,90)])")
        print("log:",log)
        runs=await fr.evaluate("JSON.parse(localStorage.getItem('protocols.v1')).runs.map(r=>[r.outcome,!!r.ended,r.scale,Object.keys(r.done).length])")
        print("runs:",runs)
        await fr.click('[data-tab="runs"]'); await pg.wait_for_timeout(200)
        await pg.screenshot(path="out/prot-runs.png")
        print("errors:",errs); await b.close()
asyncio.run(main())
