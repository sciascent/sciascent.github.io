"""Compare the Assays app's fits with SciPy curve_fit on the built-in examples and random synthetic data."""
import os, tempfile
import asyncio, json, math
import numpy as np
from scipy.optimize import curve_fit
from scipy import stats
from playwright.async_api import async_playwright

PYF={
 "mm":lambda x,v,k: v*x/(k+x),
 "hill":lambda x,v,k,n: v*x**n/(k**n+x**n),
 "subinh":lambda x,v,k,ki: v*x/(k+x*(1+x/ki)),
 "dose":lambda x,b,t,l,h: b+(t-b)/(1+10**((l-np.log10(x))*h)),
 "linear":lambda x,a,b: a+b*x,
 "quad":lambda x,a,b,c: a+b*x+c*x*x,
 "decay":lambda x,s,k,p: s*np.exp(-k*x)+p,
 "assoc":lambda x,y0,pl,k: y0+(pl-y0)*(1-np.exp(-k*x)),
}
rng=np.random.default_rng(7)
def synth(model):
    if model=="mm": x=np.array([.02,.05,.1,.2,.4,.8,1.6,3.2]); p=(80,.25)
    if model=="hill": x=np.array([.05,.1,.2,.3,.5,.8,1.2,2,4]); p=(50,.4,2.2)
    if model=="subinh": x=np.array([.05,.1,.2,.5,1,2,4,8,16]); p=(100,.3,5)
    if model=="dose": x=np.array([.01,.03,.1,.3,1,3,10,30,100]); p=(3,98,0.1,-1.1)
    if model=="linear": x=np.array([0,.1,.2,.4,.6,.8,1.0]); p=(.01,.62)
    if model=="quad": x=np.array([0,.25,.5,1,1.5,2]); p=(.02,.9,-.12)
    if model=="decay": x=np.array([0,5,10,20,40,60,90,120]); p=(95,.045,4)
    if model=="assoc": x=np.array([0,1,2,4,8,15,30,60]); p=(2,50,.12)
    xs=np.repeat(x,3); y=PYF[model](xs,*p); y=y+rng.normal(0,0.03*np.abs(y).max(),y.size)
    return xs,y,p

async def main():
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        pg=await b.new_page()
        await pg.goto("http://127.0.0.1:8765/hpc-workbench.html#assays"); await pg.wait_for_timeout(1500)
        fr=None
        for f in pg.frames:
            try:
                if await f.evaluate("document.title")=="Assays": fr=f
            except Exception: pass
        worst=0
        for model in PYF:
            xs,ys,ptrue=synth(model)
            js=await fr.evaluate("""([m,X,Y])=>{const A=window.__assay,M=A.MODELS[m];const r=A.fitLM(M.f,X,Y,X.map(()=>1),M.guess(X,Y),M.params.map(()=>true));return {p:r.p,se:r.se,r2:r.r2,conv:r.conv,it:r.it,t:r.t}}""",[model,xs.tolist(),ys.tolist()])
            p0=js["p"]
            popt,pcov=curve_fit(PYF[model],xs,ys,p0=[v*1.05 for v in p0],maxfev=50000)
            perr=np.sqrt(np.diag(pcov))
            dp=max(abs(a-c)/max(abs(c),1e-9) for a,c in zip(js["p"],popt))
            dse=max(abs(a-c)/max(abs(c),1e-12) for a,c in zip(js["se"],perr))
            worst=max(worst,dp,dse)
            print(f"{model:7s} app p={[round(v,5) for v in js['p']]} se={[round(v,5) for v in js['se']]} | scipy p={[round(v,5) for v in popt]} se={[round(v,5) for v in perr]} | rel.diff p {dp:.1e} se {dse:.1e} conv={js['conv']} it={js['it']}")
        t=await fr.evaluate("[window.__assay.tinv(0.975,5),window.__assay.tinv(0.975,22),window.__assay.tinv(0.975,1)]")
        print("t app:",t,"scipy:",[stats.t.ppf(.975,d) for d in (5,22,1)])
        print("worst relative difference:",f"{worst:.2e}")
        # examples through the UI model + python export
        out=await fr.evaluate("""()=>{const A=window.__assay;const res={};for(const k of Object.keys(A.EXAMPLES)){A.newAssay(k,A.EXAMPLES[k]);const a=A.store.data.assays[A.store.data.assays.length-1];res[k]={p:a.fit.p,se:a.fit.se,warn:a.fit.warn,py:A.pyOf(a)};document.querySelector('#asDlg').close()}return res}""")
        for k,v in out.items():
            print("example",k,[round(x,4) for x in v["p"]],v["warn"])
            open(os.path.join(tempfile.gettempdir(),f"fit_{k}.py"),"w").write(v["py"])
        await pg.screenshot(path="out/assays-list.png")
        await b.close()
asyncio.run(main())
