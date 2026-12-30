/* ribbon.js: the backbone of proteins and nucleic acids as smooth ribbons, for molstage.js (put in by build.py). 3Dmol's own cartoon
   is flat slabs through few points; here helices are round (their curve follows the axis of the helix), strands are evened out and end
   in an arrow, loops are tubes, and every surface has its true normal, so that light runs over it without facets.

   Ribbon.draw(viewer, M, layers)   layers: [{mask, style: "cartoon" | "trace", size, op, color(atom) -> number, soft}]. Where two layers
                                    hold the same residue the later one draws it. Gives the shapes, for Ribbon.clear()
   Ribbon.path(M, flat)             the curves alone: [{res, kind, ss, P, T, D}], for the tests */
const Ribbon=(()=>{
  const add=(a,b,k)=>[a[0]+b[0]*k,a[1]+b[1]*k,a[2]+b[2]*k], sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]], dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2], cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const len=a=>Math.sqrt(dot(a,a)), unit=(a,fb)=>{const l=len(a); return l>1e-5?[a[0]/l,a[1]/l,a[2]/l]:fb||[0,0,1]}, side=a=>unit(cross(a,Math.abs(a[0])<.8?[1,0,0]:[0,1,0]));
  const step=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a))); return t*t*(3-2*t)}, mix=(a,b,t)=>a+(b-a)*t;
  const HALF={h:1.32,s:1.16}, FLAT={h:.2,s:.19}, COIL=.25, HEAD=1.95, BASE=.85;      /* Å: half the width, half the thickness, a loop's radius, an arrow's half width, where it starts */

  function runs(M){
    const out=[], at=(r,...N)=>{for(const n of N){const k=r.names.indexOf(n); if(k>=0) return M.atoms[r.atoms[k]]} return null}, p=a=>[+a.x,+a.y,+a.z];
    for(const C of M.chains){let run=null, was=null;
      for(const i of C.res){
        const r=M.residues[i]; if(r.kind!=="protein"&&r.kind!=="nucleic") continue; const nuc=r.kind==="nucleic", a=nuc?at(r,"P","O5'","O5*","C5'","C5*","C3'","C3*"):at(r,"CA"); if(!a||!isFinite(a.x+a.y+a.z)) continue;
        const q=p(a), d=was?len(sub(q,run.P0[run.P0.length-1])):0, next=was&&(r.resi-was.resi===1||r.resi===was.resi);
        if(!run||run.kind!==r.kind||d<.5||!(d<(nuc?8.6:4.6)||(next&&d<(nuc?11:6.5)))){run={kind:r.kind,res:[],at:[],P0:[],O:[],base:[],ss:[]}; out.push(run)}
        const o=nuc?null:at(r,"O","OT1","O1","OC1"), b=nuc?(at(r,"N9")?at(r,"N1"):at(r,"N3"))||null:null;
        run.res.push(i); run.at.push(M.resOf&&r.atoms[r.names.indexOf(String(a.atom).trim().toUpperCase())]); run.P0.push(q); run.O.push(o&&p(o)); run.base.push(b&&p(b)); run.ss.push(nuc?"n":a.ss==="h"||a.ss==="s"?a.ss:"c");
        if(nuc){const e=at(r,"O3'","O3*","C3'","C3*"); run.end=e&&p(e)} was=r;
      }}
    /* a strand of nucleic acid ends at its last O3', not at its last P */
    for(const r of out) if(r.kind==="nucleic"&&r.end&&len(sub(r.end,r.P0[r.P0.length-1]))>2) r.tail=true;
    return out;
  }
  /* bits of helix or strand that are too short to have a shape are drawn as loop */
  function shapeOf(ss){const o=ss.slice(); for(let i=0;i<o.length;){let j=i; while(j<o.length&&o[j]===o[i]) j++; if(o[i]==="h"&&j-i<3||o[i]==="s"&&j-i<2) o.fill("c",i,j); i=j} return o}

  function path(M,flat){
    const R=runs(M);
    for(const r of R){
      if(r.tail){r.P0.push(r.end); r.O.push(null); r.base.push(null); r.ss.push("n")}
      const n=r.P0.length, ss=r.shape=shapeOf(r.ss), at=(L,i)=>L[Math.max(0,Math.min(n-1,i))]; let P=r.P0.map(p=>p.slice());
      /* strands run straight through the zigzag of their residues */
      if(flat) for(let k=0;k<2;k++){const Q=P; P=Q.map((p,i)=>ss[i]==="s"&&i>0&&i<n-1?[0,1,2].map(c=>(Q[i-1][c]+2*p[c]+Q[i+1][c])/4):p)}
      const bend=P.map((p,i)=>i>0&&i<n-1?[0,1,2].map(c=>P[i-1][c]+P[i+1][c]-2*p[c]):null), axis=new Array(n).fill(null);
      for(let i=0;i<n;i++) if(ss[i]==="h"){let a=[0,0,0]; for(const k of [i-2,i-1,i,i+1]) if(k>0&&k+1<n-1+1&&ss[k]==="h"&&ss[k+1]==="h"&&bend[k]&&bend[k+1]) a=add(a,unit(cross(bend[k],bend[k+1])),1); if(len(a)>.2) axis[i]=unit(a)}
      for(let i=1;i<n;i++) if(ss[i]==="h"&&!axis[i]&&ss[i-1]==="h") axis[i]=axis[i-1]; for(let i=n-2;i>=0;i--) if(ss[i]==="h"&&!axis[i]&&ss[i+1]==="h") axis[i]=axis[i+1];
      /* tangents: half the way from the one before to the one after; round a helix they are longer, which makes a circle of it */
      const T=P.map((p,i)=>{
        if(n<2) return [0,0,1]; if(i===0||i===n-1){const c=sub(at(P,i+1),at(P,i-1)); return c}
        const c=sub(P[i+1],P[i-1]).map(x=>x/2), a=axis[i]; if(!a) return c; const up=dot(c,a), in_=ss[i-1]==="h"&&ss[i+1]==="h"; return add([0,0,0].map((_,k)=>(c[k]-a[k]*up)*(in_?1.88:1.4)),a,up)});
      /* how the ribbon lies: along the axis of a helix, across the hydrogen bonds of a strand */
      let D=P.map((p,i)=>{
        const t=unit(T[i]); let d=null; if(axis[i]) d=axis[i]; else if(r.O[i]&&i<n-1){const A=sub(r.P0[i+1],r.P0[i]); d=cross(cross(A,sub(r.O[i],r.P0[i])),A)} else if(bend[i]) d=cross(t,bend[i]);
        if(!d||len(d)<1e-4) return null; d=add(d,t,-dot(d,t)); return len(d)<1e-4?null:unit(d)});
      for(let i=0;i<n;i++) if(!D[i]) D[i]=i?D[i-1]:D.find(Boolean)||side(unit(T[0]));
      for(let i=1;i<n;i++) if(dot(D[i],D[i-1])<0) D[i]=D[i].map(x=>-x);
      for(let k=0;k<3;k++){const E=D; D=E.map((d,i)=>ss[i]==="h"||i===0||i===n-1?d:unit([0,1,2].map(c=>E[i-1][c]+2*d[c]+E[i+1][c]),d))}
      Object.assign(r,{P,T,D,n});
    }
    return R;
  }
  /* a point of the curve, u in residues: where it is, which way it goes, which way the ribbon is wide */
  function on(r,u){
    const n=r.n; if(n<2) return null; const i=Math.max(0,Math.min(n-2,Math.floor(u))), t=u-i, a=r.P[i], b=r.P[i+1], p=r.T[i], q=r.T[i+1], t2=t*t, t3=t2*t;
    const h0=2*t3-3*t2+1, h1=t3-2*t2+t, h2=3*t2-2*t3, h3=t3-t2, g0=6*t2-6*t, g1=3*t2-4*t+1, g3=3*t2-2*t, C=[0,0,0], V=[0,0,0], W=[0,0,0], k=t*t*(3-2*t);
    for(let c=0;c<3;c++){C[c]=h0*a[c]+h1*p[c]+h2*b[c]+h3*q[c]; V[c]=g0*a[c]+g1*p[c]-g0*b[c]+g3*q[c]; W[c]=mix(r.D[i][c],r.D[i+1][c],k)}
    const v=len(V)||1e-6, T=unit(V,unit(sub(b,a))); let w=add(W,T,-dot(W,T)); w=len(w)<1e-3?side(T):unit(w); return {C,T,D:w,N:cross(T,w),v};
  }
  /* half the width, half the thickness and how square the section is, at u. Every helix and strand begins and ends as wide as a loop, where its residues do */
  function cut(r,u,s,after){
    const i=Math.max(0,Math.min(r.n-1,Math.round(u))), S=r.shape, c=S[i], R=COIL*Math.sqrt(s), w=.6+.4*s; if(c!=="h"&&c!=="s") return [R,R,2];
    let a=i, b=i; while(a>0&&S[a-1]===c) a--; while(b<r.n-1&&S[b+1]===c) b++; const lo=a?a-.5:-1, hi=b<r.n-1?b+.5:r.n;
    if(c==="s"){const x0=b-BASE, tip=b<r.n-1?b+.5:b; if(u>x0||(after&&u>=x0)){const x=(u-x0)/(tip-x0); return [mix(HEAD*w,R,Math.min(1,x)),mix(FLAT.s*s,R,step(.6,1,x)),mix(4,2,step(.6,1,x))]} const g=step(lo,lo+.45,u); return [mix(R,HALF.s*w,g),mix(R,FLAT.s*s,g),mix(2,4,g)]}
    const g=Math.min(step(lo,lo+.7,u),1-step(hi-.7,hi,u)); return [mix(R,HALF.h*w,g),mix(R,FLAT.h*s,g),mix(2,3.4,g)];
  }
  const Q=[[350,10,20],[900,8,16],[2000,6,14],[5000,4,10],[1/0,3,8]];

  function draw(v,M,layers){
    const own=new Int16Array(M.residues.length).fill(-1), all={}; let total=0;
    const cur=k=>{const f=layers[k].style==="cartoon"; return all[f]||(all[f]=path(M,f))};
    const first=layers.length?cur(0):[]; for(const r of first) r.res.forEach((i,k)=>{for(let q=layers.length-1;q>=0;q--) if(layers[q].mask[r.at[k]]){own[i]=q; total++; break}});
    const [,STEPS,RING]=Q.find(q=>total<=q[0]), cs=[], sn=[]; for(let k=0;k<RING;k++){const t=2*Math.PI*(k+.5)/RING; cs.push(Math.cos(t)); sn.push(Math.sin(t))}
    const shapes=[];
    layers.forEach((L,q)=>{
      if(!total) return; const S=v.addShape({}); S.color=undefined; S.opacity=L.op??1; const geo=S.geo, s=L.size||1; let any=false;
      const room=n=>geo.updateGeoGroup(n);
      /* one ring of points; the light needs to know how fast the section grows as well */
      const ring=(G,f,sec,da,db,col,flip)=>{
        const V=G.vertexArray, N=G.normalArray, K=G.colorArray, [a,b,e]=sec, at=G.vertices; let o=at*3; const pw=2/e;
        for(let k=0;k<RING;k++,o+=3){
          const c=cs[k], z=sn[k], X=Math.sign(c)*Math.pow(Math.abs(c),pw), Y=Math.sign(z)*Math.pow(Math.abs(z),pw), x=a*X, y=b*Y; let nx,ny,nt;
          if(flip){nx=ny=0; nt=flip} else{nx=Math.sign(X)*Math.pow(Math.abs(X),e-1)/a; ny=Math.sign(Y)*Math.pow(Math.abs(Y),e-1)/b; nt=-(Math.pow(Math.abs(X),e)*da/a+Math.pow(Math.abs(Y),e)*db/b)}
          const l=Math.sqrt(nx*nx+ny*ny+nt*nt)||1;
          for(let j=0;j<3;j++){V[o+j]=f.C[j]+f.D[j]*x+f.N[j]*y; N[o+j]=(f.D[j]*nx+f.N[j]*ny+f.T[j]*nt)/l; K[o+j]=col[j]}
        }
        G.vertices+=RING; return at;
      };
      const join=(G,a,b)=>{const F=G.faceArray; let o=G.faceidx; for(let k=0;k<RING;k++){const m=(k+1)%RING; F[o++]=a+k;F[o++]=a+m;F[o++]=b+k;F[o++]=b+k;F[o++]=a+m;F[o++]=b+m} G.faceidx=o};
      const lid=(G,f,sec,col,way)=>{const a=ring(G,f,sec,0,0,col,way), c=G.vertices, o=c*3; for(let j=0;j<3;j++){G.vertexArray[o+j]=f.C[j]; G.normalArray[o+j]=f.T[j]*way; G.colorArray[o+j]=col[j]} G.vertices++; const F=G.faceArray; let i=G.faceidx; for(let k=0;k<RING;k++){F[i++]=c;F[i++]=a+k;F[i++]=a+(k+1)%RING} G.faceidx=i};
      const rod=(p,q2,rad,col)=>{const t=unit(sub(q2,p)), d=side(t), f=C=>({C,T:t,D:d,N:cross(t,d)}), G=room(RING*4+2), sec=[rad,rad,2]; join(G,ring(G,f(p),sec,0,0,col),ring(G,f(q2),sec,0,0,col)); lid(G,f(q2),sec,col,1)};
      const rgb=n=>[(n>>16&255)/255,(n>>8&255)/255,(n&255)/255];
      for(const r of cur(q)){
        if(r.n<2) continue; const round=L.style==="trace", tube=COIL*1.7*s, sec=(u,after)=>round?[tube,tube,2]:r.kind==="nucleic"?[.46*Math.sqrt(s),.46*Math.sqrt(s),2]:cut(r,u,s,after);
        const mine=k=>k>=0&&k<r.res.length&&own[r.res[k]]===q, cols=r.at.map(i=>rgb(L.color(M.atoms[i])));
        for(let k=0;k<r.res.length;k++){
          if(!mine(k)) continue; any=true; const lo=Math.max(0,k-.5), hi=k===r.res.length-1?r.n-1:Math.min(r.n-1,k+.5); if(hi<=lo) continue;
          const U=[]; const n=Math.max(2,Math.round(STEPS*(hi-lo))); for(let i=0;i<=n;i++) U.push(lo+(hi-lo)*i/n);
          /* where an arrow starts, the strand ends in a flat shoulder */
          let head=-1; if(!round&&r.kind==="protein") for(let j=k;j<=k+1&&j<r.res.length;j++) if(r.shape[j]==="s"&&r.shape[j+1]!=="s"){const x=j-BASE; if(x>lo&&x<hi&&r.shape[k]==="s") head=x}
          if(head>=0){const i=U.findIndex(u=>u>=head); if(Math.abs(U[i]-head)<.02) U[i]=head; else U.splice(i,0,head)}
          const G=room(RING*(U.length+7)+2), tint=u=>{if(!L.soft) return cols[k]; const d=u-k, o=cols[Math.max(0,Math.min(cols.length-1,d<0?k-1:k+1))], t=Math.abs(d); return cols[k].map((c,j)=>mix(c,o[j],t))};
          let last=-1, f=null; const h=.03;
          U.forEach((u,i)=>{
            f=on(r,u); const col=tint(u), z=u===head, slope=(x,a)=>{const x0=Math.max(lo,x-(a?0:h)), x1=Math.min(hi,x+(z&&!a?0:h)), p=sec(x0,a), q2=sec(x1,a), d=(x1-x0)*f.v||1; return [(q2[0]-p[0])/d,(q2[1]-p[1])/d]};
            if(i===0&&!mine(k-1)) lid(G,f,sec(u),col,-1);
            const [da,db]=z?[0,0]:slope(u), a=ring(G,f,sec(u),da,db,col); if(last>=0) join(G,last,a); last=a;
            if(z){const b=ring(G,f,sec(u),0,0,col,-1), c=ring(G,f,sec(u,true),0,0,col,-1); join(G,b,c); const [ea,eb]=slope(u,true); last=ring(G,f,sec(u,true),ea,eb,col)}
            if(i===U.length-1&&!mine(k+1)) lid(G,f,sec(u),col,1);
          });
          if(!round&&r.base[k]&&r.kind==="nucleic"&&k+1<r.n) rod(on(r,k+.5).C,r.base[k],.3*Math.sqrt(s),cols[k]);
        }
      }
      if(any) shapes.push(S); else v.removeShape(S);
    });
    return shapes;
  }
  /* their memory on the graphics chip goes with them */
  const clear=(v,L)=>{for(const S of L){try{const o=S.renderedShapeObj; if(o) o.children.forEach(c=>{if(c.geometry&&c.geometry.dispose) c.geometry.dispose(); if(c.material&&c.material.dispose) c.material.dispose()})}catch(_){/* never drawn */} v.removeShape(S)}};
  return {draw,clear,path,on,cut,shapeOf};
})();
