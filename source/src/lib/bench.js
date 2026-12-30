/* bench.js: what a set of benchmarks says about how to run something. Benchmarks and Main use it, as Bench.

   Speeds are compared only within a cell: one cluster and partition, one program, one size (numbers of atoms within 2 %), the
   same QM region and the same kind of speed. A cell has a row for each amount of resources (4 nodes, or 2 GPUs), with the best
   of the setups tried on it. Versions of a program, ranks x threads, flags and timesteps are alternatives within a row; a speed
   is counted at the most common timestep, so that 4 fs is not taken for a better setup than 2 fs.

   Bench.study(runs)        {cells, ofCell: Map(run -> cell), ofSize: Map(run -> key), at: Map(key -> context)}
   Bench.estimate(at, n, {ver, dt})   the same rows for a system of n atoms in one context, worked out from the sizes around it
   Both name the rows: fastest, cheapest (fewest hours for a ns) and balance (the fastest that keeps KEEP of the best efficiency) */
const Bench=(()=>{
  const KEEP=.7, SAME=1.02, FAR=3;
  const txt=s=>String(s??"").trim(), low=s=>txt(s).toLowerCase(), pl=(n,w)=>`${n} ${w}${n===1?"":"s"}`, whole=n=>Number(n).toLocaleString("en-GB"), uniq=L=>[...new Set(L)];
  const size=n=>n>=1e6?+(n/1e6).toPrecision(3)+"M":n>=1e4?+(n/1e3).toPrecision(3)+"k":whole(n);
  const by=(L,fn)=>{const m=new Map(); for(const x of L){const [k,t]=fn(x); if(!m.has(k)) m.set(k,{key:k,title:t,items:[]}); m.get(k).items.push(x)} return [...m.values()]};
  const top=(L,f)=>L.reduce((a,b)=>a==null||f(b)>f(a)?b:a,null);
  const common=(L,k)=>{const n=new Map(); L.forEach(x=>{if(x[k]) n.set(x[k],(n.get(x[k])||0)+1)}); return n.size?[...n].sort((a,b)=>b[1]-a[1]||a[0]-b[0])[0][0]:null};

  /* where it ran, and with what */
  const place=r=>{const c=txt(r.cluster)||"No cluster", p=txt(r.part), t=p?`${c}, ${p}`:`${c}, ${r.gpus?"GPU":"CPU"}, partition not known`; return [low(t),t]};
  const soft=r=>{const t=txt(r.soft)||"Software not known"; return [low(t),t]};
  const context=r=>{const a=place(r), b=soft(r); return [a[0]+"|"+b[0],`${a[1]}, ${b[1]}`]};
  const versions=L=>uniq(L.map(r=>txt(r.ver)).filter(Boolean)).sort((a,b)=>b.localeCompare(a,undefined,{numeric:true}));
  /* cores: how many a node has, from the runs that used most of one. Where runs on several nodes exist a node counts whole, as it
     is billed, however few of its cores a setup used */
  function contexts(R){
    return new Map(by(R,context).map(g=>{const C=g.items.filter(r=>!r.gpus&&r.nodes>0), n=C.map(r=>(r.cores||(r.ranks||0)*(r.omp||1))/r.nodes).filter(x=>x>0);
      return [g.key,{key:g.key,title:g.title,place:place(g.items[0]),soft:soft(g.items[0]),items:g.items,multi:C.some(r=>r.nodes>1),cores:n.length?n.reduce((a,b)=>Math.max(a,b)):0}]}));
  }

  /* one size: numbers of atoms within 2 % of the smallest of them, with the same QM region and the same kind of speed */
  const atomsOf=L=>uniq(L.map(r=>r.atoms).filter(x=>x>0)).sort((a,b)=>a-b);
  const sizeText=A=>{const a=A[0], b=A[A.length-1], f=size(a)===size(b)?whole:size; return a===b?whole(a):`${f(a)} to ${f(b)}`};
  const sizeTitle=L=>{const A=atomsOf(L), q=L[0]&&L[0].qm; return A.length?sizeText(A)+" atoms"+(q?`, ${whole(q)} QM`:""):`${txt(L[0]&&L[0].sys)||"No name"}, number of atoms not known`};
  function sizes(R){
    const last=new Map(), out=[];
    for(const r of R.filter(r=>r.atoms>0).sort((a,b)=>a.atoms-b.atoms)){
      const k=(r.qm||"")+"|"+(r.unit||""), g=last.get(k); if(g&&r.atoms<=g.from*SAME) g.items.push(r); else {const n={key:`n|${r.atoms}|${k}`,from:r.atoms,items:[r]}; last.set(k,n); out.push(n)}}
    out.push(...by(R.filter(r=>!(r.atoms>0)),r=>["?|"+low(r.sys)+"|"+(r.unit||""),""]).map(g=>({...g,from:0})));
    out.forEach(g=>{g.title=sizeTitle(g.items)}); return out;
  }

  /* what a run took: [key, words, how many, of what] */
  function resource(r,c){
    const n=+r.nodes||0; if(r.gpus>0) return [`g|${n}|${r.gpus}`,n>1?`${pl(n,"node")}, ${pl(r.gpus,"GPU")}`:pl(r.gpus,"GPU"),r.gpus,"GPU"];
    if(n&&c.multi) return [`n|${n}`,pl(n,"node"),n*(c.cores||1),c.cores?"core":"node"];
    const k=r.cores||(r.ranks||0)*(r.omp||1); return k?[`c|${k}`,pl(k,"core"),k,"core"]:n?[`n|${n}`,pl(n,"node"),n,"node"]:["?","Resources not known",0,""];
  }
  /* how it was started: 48 × 1 each (ranks × threads on each node), or in words */
  function setup(r,long){
    const n=r.nodes>1?r.nodes:1, per=x=>+(x/n).toFixed(1), each=n>1?long?" per node":" each":"";
    if(r.ranks&&r.omp) return long?`${pl(per(r.ranks),"rank")} × ${pl(r.omp,"thread")}${each}`:`${per(r.ranks)} × ${r.omp}${each}`;
    return r.ranks?`${pl(per(r.ranks),"rank")}${each}`:r.cores?`${pl(per(r.cores),"core")}${each}`:"";
  }

  function judge(o){
    const W=o.rows.filter(r=>r.speed>0), sure=W.filter(r=>!r.rough), T=sure.length?sure:W, min={};
    T.forEach(r=>{if(r.cost!=null) min[r.unit]=Math.min(min[r.unit]??Infinity,r.cost)}); W.forEach(r=>{r.eff=r.cost!=null&&min[r.unit]?min[r.unit]/r.cost:null});
    o.fastest=top(T,r=>r.speed); const S=o.fastest?T.filter(r=>r.unit===o.fastest.unit&&r.cost!=null):[];
    o.cheapest=top(S,r=>-r.cost)||o.fastest; o.balance=top(S.filter(r=>r.eff>=KEEP),r=>r.speed)||o.fastest; return o;
  }
  const row=(g,c,best,speed)=>{const q=resource(best,c); return {key:g.key,title:g.title,items:g.items,top:best,speed,n:q[2],unit:q[3],cost:q[2]&&speed>0?q[2]*24/speed:null}};
  const order=(a,b)=>a.unit.localeCompare(b.unit)||a.n-b.n||(a.top.nodes||0)-(b.top.nodes||0);
  const at=(L,dt)=>{const D=uniq(L.map(r=>r.dt).filter(Boolean)); dt=dt||(D.length>1?common(L,"dt"):null); return [r=>(r.perf||0)*(dt&&r.dt?dt/r.dt:1),dt]};

  function study(R){
    const C=contexts(R), ofSize=new Map(), ofCell=new Map(), cells=[];
    for(const s of sizes(R)){
      s.items.forEach(r=>ofSize.set(r,s.key));
      for(const g of by(s.items,context)){
        const c=C.get(g.key), [sp,dt]=at(g.items), cell=judge({key:s.key+"|"+g.key,from:s.from,title:sizeTitle(g.items),at:c,items:g.items,sp,dt,rows:by(g.items,r=>resource(r,c)).map(k=>{const b=top(k.items,sp); return row(k,c,b,sp(b))}).sort(order)});
        cells.push(cell); g.items.forEach(r=>ofCell.set(r,cell));
      }
    }
    return {cells,ofCell,ofSize,at:C};
  }

  /* for a system of n atoms: between two sizes that ran on the same resources the speed is read off the straight line between
     them, in logarithms; beyond the last one it goes on as it went between the last two (never better than with the number of
     atoms), up to three times the size. What is far from any run is marked rough and named only if there is nothing better.
     The setup is that of the size closest to it */
  const usable=r=>r.perf>0&&r.atoms>0&&!r.qm&&r.unit!=="steps";
  function estimate(c,n,o){
    o=o||{}; const L=c.items.filter(r=>usable(r)&&(!o.ver||txt(r.ver)===o.ver)), [sp,dt]=at(L,o.dt||common(L,"dt")), ln=Math.log, rows=[];
    for(const g of by(L,r=>resource(r,c))){
      const P=sizes(g.items).map(s=>{const b=top(s.items,sp); return {a:b.atoms,p:sp(b),r:b,items:s.items}}).sort((x,y)=>x.a-y.a), off=p=>Math.abs(ln(p.a/n));
      const hit=P.filter(p=>off(p)<=ln(SAME)+1e-9).sort((x,y)=>off(x)-off(y))[0], i=P.findIndex(p=>p.a>n), lo=i<0?P[P.length-1]:P[i-1], hi=i<0?null:P[i]; let near, speed, how, from, other=null;
      if(hit){near=hit; speed=hit.p; how="measured"; from=[hit]}
      else if(lo&&hi){const t=ln(n/lo.a)/ln(hi.a/lo.a); speed=Math.exp(ln(lo.p)+t*(ln(hi.p)-ln(lo.p))); near=t<.5?lo:hi; other=near===lo?hi:lo; how=hi.a/lo.a>FAR*FAR?"rough":"between"; from=[lo,hi]}
      else {near=lo||hi; const k=Math.max(n/near.a,near.a/n), q=lo?P[P.length-2]:P[1]; if(k>FAR) continue; const m=q?Math.max(-1,Math.min(0,ln(near.p/q.p)/ln(near.a/q.a))):-1; speed=near.p*Math.pow(n/near.a,m); how=k<=1.25?"near":"rough"; from=[near]}
      rows.push({...row(g,c,near.r,speed),how,rough:how==="rough",from:from.map(p=>p.a),tried:near.items.length,other:other&&setup(other.r)!==setup(near.r)?other:null});
    }
    return judge({at:c,n,dt,rows:rows.sort(order)});
  }
  return {study,estimate,contexts,place,soft,context,versions,sizes,sizeTitle,sizeText,atomsOf,resource,setup,usable,common,by,size,whole,KEEP};
})();
