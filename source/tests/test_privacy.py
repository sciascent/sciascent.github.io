import os
import asyncio, json, glob
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        ctx=await b.new_context(viewport={"width":412,"height":915})
        seed=json.load(open('out/seed.json'))
        await ctx.add_init_script("try{if(window.top===window&&!sessionStorage.s){localStorage.clear();const s=%s;for(const k in s)localStorage.setItem(k,s[k]);sessionStorage.s=1}}catch(e){}"%json.dumps(seed))
        pg=await ctx.new_page(); cons=[]
        pg.on("console",lambda m: cons.append(m.text) if m.type=="error" else None)
        await pg.goto("http://127.0.0.1:8765/control-center.html"); await pg.wait_for_timeout(1200)
        print("page ready",flush=True)
        r=await asyncio.wait_for(pg.evaluate("""async()=>{
          const out={};
          const P=window.SuitePrivacy;
          P.save({offline:true,off:{},log:true});
          try{await fetch('https://api.crossref.org/works?query=x&mailto=me@x.org');out.offline='NOT BLOCKED'}catch(e){out.offline=e.message.slice(0,60)}
          P.save({offline:false,off:{crossref:true},log:true});
          try{await fetch('https://api.crossref.org/works?rows=1');out.svcOff='NOT BLOCKED'}catch(e){out.svcOff=e.message.slice(0,60)}
          try{await fetch('https://example.com/');out.other='NOT BLOCKED'}catch(e){out.other=e.message.slice(0,70)}
          try{await fetch('/api/relay?url='+encodeURIComponent('https://api.crossref.org/works'));out.relay='NOT BLOCKED'}catch(e){out.relay=e.message.slice(0,60)}
          P.save({offline:false,off:{},log:true});
          await new Promise(r=>setTimeout(r,1000));
          out.log=P.log().map(x=>[x.svc,x.st,x.path.slice(0,60),x.via||'']);
          return out}"""),20)
        print(json.dumps(r,indent=1,ensure_ascii=False))
        # CSP: bypass the wrapper with the native XHR-free path: an <img> to another host and a raw fetch from a fresh iframe-less context
        csp=await pg.evaluate("""()=>new Promise(res=>{const i=new Image();i.onload=()=>res('IMG LOADED (bad)');i.onerror=()=>res('img blocked');i.src='https://example.com/x.png';setTimeout(()=>res('timeout'),3000)})""")
        print("CSP image:",csp, "| CSP console:", [c for c in cons if 'Content Security Policy' in c][:1])
        # encryption: set a passphrase, back up the workbench suite through the server, check the file
        await pg.evaluate("window.SuiteLock.enable('correct horse battery')")
        await pg.goto("http://127.0.0.1:8765/hpc-workbench.html#assays"); await pg.wait_for_timeout(1500)
        await pg.evaluate("window.suiteBackup.sweep(true)"); await pg.wait_for_timeout(2500)
        files=sorted(glob.glob('/tmp/sciascent-backups/*'))
        print("backup files:",[f.split('/')[-1] for f in files])
        one=[f for f in files if 'assay-fits' in f][0]; txt=open(one).read(); j=json.loads(txt)
        print("sealed:",j['format'],j['cipher'],'| plaintext leaked:', 'Esterase' in txt or 'Vmax' in txt)
        # restore with the key on this device
        r2=await pg.evaluate("""async(n)=>{const d=await (await fetch('/'+n)).json();const o=await window.SuiteLock.open(d);return [o.format,o.app,Object.keys(o.json)]}""",one.split('/')[-1])
        print("open with stored key:",r2)
        # a new device: no key in IndexedDB, passphrase typed in the sheet
        ctx2=await b.new_context(); pg2=await ctx2.new_page()
        await pg2.goto("http://127.0.0.1:8765/control-center.html"); await pg2.wait_for_timeout(800)
        async def typepass():
            await pg2.wait_for_selector('dialog.sx-dlg [data-p]'); await pg2.fill('dialog.sx-dlg [data-p]','wrong one'); await pg2.click('dialog.sx-dlg:has([data-p]) [data-ok]')
            await pg2.wait_for_timeout(2500)
            await pg2.wait_for_selector('dialog.sx-dlg [data-p]'); await pg2.fill('dialog.sx-dlg [data-p]','correct horse battery'); await pg2.click('dialog.sx-dlg:has([data-p]) [data-ok]')
        t=asyncio.create_task(typepass())
        r3=await pg2.evaluate("""async(d)=>{try{const o=await window.SuiteLock.open(d);return ['ok',o.app,(o.json['assays.v1']||{}).assays.length]}catch(e){return ['err',e.message]}}""",j)
        await t
        print("new device with passphrase (after one wrong try):",r3)
        print("console errors:",[c for c in cons if 'Content Security' not in c and 'ERR_' not in c][:5])
        await b.close()
asyncio.run(main())
