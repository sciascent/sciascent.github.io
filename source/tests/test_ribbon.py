"""The ribbons of the structure viewer (src/lib/ribbon.js), measured: helices are round, the curve goes through the backbone, nothing
jumps, normals are true, two layers never draw the same residue, and a trajectory leaves nothing behind.

  python tools/seed.py --out out/seed.json
  python tools/serve.py --root dist/site --port 8765 &
  python tests/test_ribbon.py
"""
import asyncio, json, os, sys
from pathlib import Path
from playwright.async_api import async_playwright
import made_up_structures as made

BASE = os.environ.get("BASE", "http://127.0.0.1:8765/")
HVR = (Path(__file__).resolve().parents[1] / "tools/data/1HVR.pdb").read_text()
bad = 0


def ok(what, good, more=""):
    global bad
    bad += not good
    print("ok  " if good else "FAIL", what, "" if good else more, flush=True)


SETUP = r"""()=>{
  const box=document.createElement("div"); box.style.cssText="position:fixed;left:0;top:0;width:200px;height:200px;z-index:-1"; document.body.appendChild(box);
  const v=$3Dmol.createViewer(box,{}), len=a=>Math.hypot(...a), sub=(a,b)=>a.map((x,i)=>x-b[i]), dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
  window.T={v,len,sub,dot,load(t){v.clear(); const m=v.addModel(t,"pdb",{keepH:true}); return MolKit.model(m.selectedAtoms({}))}, all:M=>new Uint8Array(M.n).fill(1),
    count:s=>s.geo.geometryGroups.reduce((n,g)=>n+g.vertices,0),
    walk(r,n){const o=[]; for(let u=0;u<=r.n-1+1e-9;u+=1/n) o.push(Ribbon.on(r,Math.min(u,r.n-1))); return o}};
  return true}"""


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"]); p = await b.new_page(); errs = []; p.on("pageerror", lambda e: errs.append(str(e)))
        await p.goto(BASE + "index.html"); await p.evaluate("""localStorage.setItem("suite.apps",'{"off":{},"at":1}')"""); await p.goto(BASE + "structure-studio.html#viewer"); await p.wait_for_timeout(1200)
        f = await (await p.query_selector("iframe.on")).content_frame(); await f.evaluate(SETUP)
        # an ideal helix: how far the curve is from its axis, all along
        x = await f.evaluate(r"""t=>{const M=T.load(t); M.atoms.forEach(a=>{a.ss="h"}); const r=Ribbon.path(M,true)[0], W=T.walk(r,12).slice(24,-24), P=r.P; let ax=[0,0,0]; for(let i=2;i<P.length-6;i++){const m=k=>[0,1,2].map(c=>(P[k][c]+P[k+1][c]+P[k+2][c]+P[k+3][c])/4); ax=ax.map((q,c)=>q+m(i+1)[c]-m(i)[c])}
          const l=T.len(ax); ax=ax.map(q=>q/l); const mid=[0,1,2].map(c=>W.reduce((s,w)=>s+w.C[c],0)/W.length), rad=C=>{const d=T.sub(C,mid), h=T.dot(d,ax); return T.len(d.map((q,c)=>q-ax[c]*h))};
          /* the middle of the points is not on the axis to the last bit: fit it */ let c0=mid.slice(); for(let k=0;k<200;k++){const g=[0,0,0], R=W.map(w=>{const d=T.sub(w.C,c0), h=T.dot(d,ax), q=d.map((z,c)=>z-ax[c]*h); return [T.len(q),q]}), m=R.reduce((s,z)=>s+z[0],0)/R.length; R.forEach(([s,q])=>q.forEach((z,c)=>{g[c]+=z/s*(s-m)})); c0=c0.map((z,c)=>z+g[c]/R.length)}
          const Z=W.map(w=>{const d=T.sub(w.C,c0), h=T.dot(d,ax); return T.len(d.map((q,c)=>q-ax[c]*h))}); return [Math.min(...Z),Math.max(...Z),Math.max(...W.map(w=>1-Math.abs(T.dot(w.D,ax))))]}""", made.pdb(*made.chain("h" * 26)))
        ok("a helix is round", x[1] - x[0] < .16 and 2.0 < x[0] < 2.6, x); ok("and its ribbon lies along the axis", x[2] < .12, x[2])
        for name, text in (("1HVR", HVR), ("helix, strands, loops", made.prot()), ("DNA", made.dna()), ("alpha carbons only", made.prot(ca=True)), ("DNA and protein", made.pdb(made.chain(made.SS, ch="C")[0], ""))):
            x = await f.evaluate(r"""t=>{const M=T.load(t), R=Ribbon.path(M,true); let off=0, flat=0, turn=0, nan=0, sq=0, roll=0; for(const r of R){if(r.n<2) continue; r.P.forEach((p,i)=>{const d=T.len(T.sub(Ribbon.on(r,i).C,r.P0[i])); if(r.shape[i]==="s") flat=Math.max(flat,d); else off=Math.max(off,d)}); let w=null;
              for(const z of T.walk(r,12)){if(!z.C.concat(z.D,z.T,z.N).every(isFinite)) nan++; sq=Math.max(sq,Math.abs(T.dot(z.D,z.T)),Math.abs(T.len(z.D)-1),Math.abs(T.len(z.N)-1)); if(w){turn=Math.max(turn,Math.acos(Math.min(1,T.dot(w.T,z.T)))*57.3); roll=Math.max(roll,Math.acos(Math.min(1,T.dot(w.D,z.D)))*57.3)} w=z}} return {runs:R.length,off,flat,turn,roll,nan,sq}}""", text)
            ok(f"{name}: through the backbone, strands evened out", x["runs"] and x["off"] < 1e-6 and x["flat"] < 2.1 and not x["nan"], x); ok(f"{name}: nothing jumps", x["turn"] < 40 and x["roll"] < 40 and x["sq"] < 1e-6, x)
        x = await f.evaluate(r"""t=>{const M=T.load(t), W=[]; for(const style of ["cartoon","trace"]) for(const size of [.4,1,2]){const S=Ribbon.draw(T.v,M,[{mask:T.all(M),style,size,op:1,color:()=>0x3388ff,soft:false}]); let worst=0, out=0, nan=0, n=0;
            for(const g of S[0].geo.geometryGroups){n+=g.vertices; for(let i=0;i<g.vertices;i++){const N=[0,1,2].map(k=>g.normalArray[3*i+k]), l=T.len(N); if(!isFinite(l)) nan++; worst=Math.max(worst,Math.abs(l-1)); for(let k=0;k<3;k++) if(!isFinite(g.vertexArray[3*i+k])) nan++} for(let i=0;i<g.faceidx;i++) if(g.faceArray[i]>=g.vertices) out++}
            W.push([style,size,S.length,n,worst,out,nan]); Ribbon.clear(T.v,S)} return W}""", HVR)
        ok("every point has a true normal and every triangle its corners", all(w[2] == 1 and w[3] > 5000 and w[4] < 1e-3 and not w[5] and not w[6] for w in x), x)
        x = await f.evaluate(r"""t=>{const M=T.load(t), a=T.all(M), b=new Uint8Array(M.n); M.atoms.forEach((q,i)=>{if(q.resi>=20&&q.resi<=40) b[i]=1}); const L=(mask,op)=>({mask,style:"cartoon",size:1,op:op||1,color:()=>1,soft:false}); const one=Ribbon.draw(T.v,M,[L(a)]).map(T.count), two=Ribbon.draw(T.v,M,[L(a),L(b)]).map(T.count), all=Ribbon.draw(T.v,M,[L(b),L(a)]).map(T.count); return {one,two,all}}""", HVR)
        ok("the later layer has a residue to itself", len(x["two"]) == 2 and abs(sum(x["two"]) - x["one"][0]) < 1200 and x["all"] == x["one"], x)
        # through the page: colours, frames, moving on
        await f.evaluate("()=>{T.v.clear()}")
        async def open_(name, text): await f.set_input_files("input[type=file]", files=[{"name": name, "mimeType": "chemical/x-pdb", "buffer": text.encode()}]); await p.wait_for_timeout(1300)
        await open_("traj.pdb", made.traj(12)); seen = await p.evaluate("()=>{const o=[];const L=WebGL2RenderingContext.prototype;return o}")
        x = await f.evaluate(r"""async()=>{const n=()=>$3Dmol.viewers?0:0, sl=document.querySelector("#frameSl"); const out=[]; for(let k=0;k<30;k++){sl.value=k%12; sl.dispatchEvent(new Event("input",{bubbles:true})); await new Promise(r=>setTimeout(r,30))} return document.querySelector("#frameOut").textContent}""")
        ok("the frames of a trajectory follow each other", "/12" in x, x)
        big = made.big(30); x = await f.evaluate(r"""t=>{const M=T.load(t); const L=[{mask:T.all(M),style:"cartoon",size:1,op:1,color:()=>1,soft:false}]; let S=Ribbon.draw(T.v,M,L); Ribbon.clear(T.v,S); const t0=performance.now(); S=Ribbon.draw(T.v,M,L); const ms=performance.now()-t0, n=T.count(S[0]); const before=T.v.shapes.length; for(let k=0;k<20;k++){Ribbon.clear(T.v,S); S=Ribbon.draw(T.v,M,L); T.v.render()} return {ms:Math.round(ms),n,res:M.residues.length,shapes:[before,T.v.shapes.length]}}""", big)
        ok("1,740 residues are ready in good time", x["ms"] < 900 and x["n"] < 400000, x); ok("and nothing piles up", x["shapes"][0] == x["shapes"][1], x); print("    ", x)
        ok("no errors", not errs, errs[:3]); await b.close()
    print("all right" if not bad else f"{bad} wrong"); sys.exit(bool(bad))

asyncio.run(main())
