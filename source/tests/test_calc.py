"""Check calculator results against values computed here independently."""
import os
import asyncio, math, json, sys
from playwright.async_api import async_playwright
R=8.314462618; KB=1.380649e-23; H=6.62607015e-34
T=298.15
def eyring_k(g_kcal): return KB*T/H*math.exp(-g_kcal*4184/(R*T))
r=10**(7.5-8.07); fb=r/(1+r)
EXPECT={
 "molarity m (g)": 0.1*0.05*121.135,
 "dilution v1 (uL)": 10.0,
 "a280 uM": 0.85/43890*1e6,
 "eyring k": eyring_k(20),
 "edta mw": 372.237,
 "tris base g": 0.025*121.135,
 "tris HCl mmol": 0.025*(1-fb)*1000,
 "rcf g": 1.118e-5*8.6*13000**2,
 "energy kcal": 0.0015936*2625.499639/4.184,
 "boltz popA %": 100/(1+math.exp(-0.8*4184/(R*T))+math.exp(-1.9*4184/(R*T))),
}
JS=r"""
async()=>{
 const f=[...document.querySelectorAll('iframe')].find(x=>x.title==='Calculators').contentWindow;
 const C=f.__calc, out={};
 const run=(id,raw,solve)=>{f.__calc.open(id);const R=f.__calc.raw();Object.assign(R,raw);
   const d=f.document;for(const k in raw){const el=d.querySelector(`[data-f="${k}"]`);if(el){el.value=raw[k];}const u=d.querySelector(`[data-u="${k.replace(/u$/,'')}"]`);if(u&&k.endsWith('u')){u.value=raw[k];u.dispatchEvent(new Event('change',{bubbles:true}))}}
   for(const k in raw){const el=d.querySelector(`[data-f="${k}"]`);if(el)el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}))}
   if(solve){const b=d.querySelector(`[data-s="${solve}"]`);if(b)b.click()}
   const o=[...d.querySelectorAll('#outs .out')].map(e=>[e.querySelector('.l').textContent,e.querySelector('.v').textContent]);
   const sv=solve?d.querySelector('#i_'+solve).value:null; d.querySelector('#dlg').close(); return {o,sv};};
 out.mol=run("molarity",{m:"",c:"100",cu:"mM",v:"50",vu:"mL",mw:"121.135",mu:"g"},"m");
 out.dil=run("dilution",{c1:"1000",c1u:"mM",c2:"10",c2u:"mM",v2:"1",v2u:"mL",v1u:"µL"},"v1");
 out.a280=run("a280",{a:"0.85",eps:"43890",mw:"29500",l:"1",d:"1"});
 out.eyr=run("eyring",{g:"20",gu:"kcal/mol",t:"25",tu:"°C",ku:"s⁻¹",kap:"1"},"k");
 out.mm=run("molmass",{f:"C10H14N2Na2O8·2H2O"});
 out.buf=run("buffer",{b:"tris",ph:"7.5",c:"50",cu:"mM",v:"500",vu:"mL",t:"25",tu:"°C",pka:"8.07"});
 out.rcf=run("rcf",{r:"8.6",ru:"cm",rpm:"13000"},"g");
 out.en=run("energy",{e:"0.0015936",eu:"Eh"});
 out.bz=run("boltz",{list:"A 0\nB 0.8\nC 1.9",u:"kcal/mol",t:"25",tu:"°C"});
 out.bztable=[...f.document.querySelectorAll('table.t tr')].map(r=>r.textContent);
 return out;
}"""
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        pg=await b.new_page(viewport={"width":412,"height":915})
        await pg.goto("http://127.0.0.1:8765/hpc-workbench.html#calc"); await pg.wait_for_timeout(1500)
        out=await pg.evaluate(JS)
        print(json.dumps(out,ensure_ascii=False,indent=0)[:3000])
        await b.close()
    for k,v in EXPECT.items(): print(f"EXPECT {k}: {v:.6g}")
asyncio.run(main())
