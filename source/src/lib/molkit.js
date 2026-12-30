/* molkit.js: what the structure viewer and the QM/MM builder know about molecules (put in by build.py). No page and no drawing
   here, so it can be tested on its own.

   MolKit.model(atoms)        atoms {x,y,z,elem,atom,resn,resi,icode,chain,hetflag,b,serial} with residues, chains, ligands,
                              bonds, a grid to search in, and what each atom belongs to
   MolKit.select(M, text, picked)   a mask (Uint8Array) of the atoms a selection means, or an Error that says what is wrong:
       165, 206-208   HIS   HIS237   S160   A:237   chain A   ligand   water            short forms, any of them
       resid 160 206 to 208 and name OG   resname PET   element ZN   within 5 of ligand   same residue as (within 4 of picked)
       protein and not backbone   b > 70   resi 160+206+237 (the way PyMOL writes it)
   MolKit.near(M, mask, r)    the atoms within r of those
   MolKit.contacts(M, a, b)   polar contacts between two masks
   MolKit.fit(P, Q)           the turn and shift that put P on Q, by least squares; MolKit.pair() finds which residue goes on which */
const MolKit=(()=>{
  const AA={ALA:"A",ARG:"R",ASN:"N",ASP:"D",CYS:"C",GLN:"Q",GLU:"E",GLY:"G",HIS:"H",ILE:"I",LEU:"L",LYS:"K",MET:"M",PHE:"F",PRO:"P",SER:"S",THR:"T",TRP:"W",TYR:"Y",VAL:"V",
    HID:"H",HIE:"H",HIP:"H",HSD:"H",HSE:"H",HSP:"H",HISD:"H",HISE:"H",HISH:"H",CYX:"C",CYM:"C",CYS2:"C",ASH:"D",ASPP:"D",ASPH:"D",GLH:"E",GLUP:"E",GLUH:"E",LYN:"K",LSN:"K",MSE:"M",SEC:"U",PYL:"O"};
  const CAPS=new Set(["ACE","NME","NHE","NH2","NMA"]), NUC=new Set("A C G U I DA DC DG DT DU DI RA RC RG RU A3 A5 C3 C5 G3 G5 U3 U5 DA3 DA5 DC3 DC5 DG3 DG5 DT3 DT5 ADE CYT GUA THY URA".split(" "));
  const WATER=new Set("HOH WAT SOL TIP3 TIP4 TIP5 TIP TP3 TIP3P TIP4P SPC SPCE T3P T4P H2O DOD OPC".split(" "));
  const IONS=new Set("NA CL K MG CA ZN MN FE FE2 CU CU1 CO NI CD LI RB CS BR IOD F NA+ CL- K+ MG2+ CA2+ ZN2+ SOD CLA POT CAL CES MG2 ZN2 SR BA HG AL".split(" "));
  const BB=new Set("N H HN H1 H2 H3 HT1 HT2 HT3 CA HA HA1 HA2 HA3 C O OXT OT1 OT2 OC1 OC2 O1 O2".split(" ")), NBB=/^(P|O[12]P|OP[123]|O5'|C5'|H5''?|H5'[12]|C4'|H4'|O4'|C3'|H3'|O3'|C2'|H2''?|H2'[12]|O2'|HO2'|C1'|H1')$/;
  const METAL=new Set("LI NA K RB CS MG CA SR BA AL GA V CR MN FE CO NI CU ZN MO PD AG CD W PT AU HG".split(" ")), R={H:.31,B:.84,C:.76,N:.71,O:.66,F:.57,SI:1.11,P:1.07,S:1.05,CL:1.02,SE:1.2,BR:1.2,I:1.39};
  const HYDROPHOBIC="AVLIMFWPGC", CHARGED="DEKR", POLAR="STNQHYCDEKRG";
  const up=s=>String(s??"").trim().toUpperCase();
  const one=rn=>{rn=up(rn); return AA[rn]||(rn.length===4&&(rn[0]==="N"||rn[0]==="C")?AA[rn.slice(1)]:"")||""};
  const el=a=>up(a.elem||a.el||String(a.atom||"").replace(/[^A-Za-z]/g,"")[0]);

  function kindOf(rn,names){
    if(one(rn)||CAPS.has(rn)) return "protein"; if(NUC.has(rn)) return "nucleic"; if(WATER.has(rn)) return "water"; if(IONS.has(rn)&&names.length<=1) return "ion";
    if(names.includes("N")&&names.includes("CA")&&names.includes("C")&&names.includes("O")) return "protein";       // a modified residue of the chain
    return "ligand";
  }
  function model(atoms){
    const M={atoms,n:atoms.length,residues:[],resOf:new Int32Array(atoms.length),chains:[],kind:new Uint8Array(atoms.length)}; let last="", r=null;
    atoms.forEach((a,i)=>{
      const k=(a.model||0)+"|"+(a.chain||"")+"|"+a.resi+"|"+(a.icode||"").trim()+"|"+a.resn;
      if(k!==last){last=k; r={i:M.residues.length,chain:String(a.chain||"").trim(),resi:a.resi,icode:String(a.icode||"").trim(),resn:up(a.resn),model:a.model||0,atoms:[]}; M.residues.push(r)}
      r.atoms.push(i); M.resOf[i]=r.i;
    });
    const by=new Map();
    for(const r of M.residues){
      r.names=r.atoms.map(i=>up(atoms[i].atom)); r.kind=kindOf(r.resn,r.names); r.one=one(r.resn)||(r.kind==="protein"&&!CAPS.has(r.resn)?"X":"");
      r.label=`${r.resn||"?"} ${r.resi??""}${r.icode}`.trim(); r.id=(r.chain?r.chain+":":"")+(r.resn||"?")+(r.resi??"")+r.icode; const v=KINDS.indexOf(r.kind); r.atoms.forEach(i=>{M.kind[i]=v});
      const c=r.model+"|"+r.chain; let C=by.get(c); if(!C){C={id:r.chain,model:r.model,res:[],kinds:{}}; by.set(c,C); M.chains.push(C)} C.res.push(r.i); C.kinds[r.kind]=(C.kinds[r.kind]||0)+1;
    }
    M.ligands=M.residues.filter(r=>r.kind==="ligand").sort((a,b)=>b.atoms.length-a.atoms.length); M.hasProt=M.residues.some(r=>r.kind==="protein"||r.kind==="nucleic");
    let grid=null; Object.defineProperty(M,"grid",{get:()=>grid||(grid=gridOf(atoms)),configurable:true}); M.moved=()=>{grid=null};
    let bonds=null; Object.defineProperty(M,"bonds",{get:()=>bonds||(bonds=bondsOf(M)),configurable:true});
    return M;
  }
  const KINDS=["","protein","nucleic","ligand","ion","water"], CELL=4;
  const cell=(x,y,z)=>((Math.floor(x/CELL)+4096)*8192+(Math.floor(y/CELL)+4096))*8192+(Math.floor(z/CELL)+4096);
  function gridOf(atoms){const m=new Map(); atoms.forEach((a,i)=>{const k=cell(a.x,a.y,a.z); const L=m.get(k); if(L) L.push(i); else m.set(k,[i])}); return m}
  /* each(j, distance squared) for the atoms within r of a point */
  function around(M,p,r,each){
    const n=Math.ceil(r/CELL), r2=r*r; for(let i=-n;i<=n;i++) for(let j=-n;j<=n;j++) for(let k=-n;k<=n;k++){
      const L=M.grid.get(cell(p.x+i*CELL,p.y+j*CELL,p.z+k*CELL)); if(!L) continue;
      for(const q of L){const b=M.atoms[q], dx=b.x-p.x, dy=b.y-p.y, dz=b.z-p.z, d=dx*dx+dy*dy+dz*dz; if(d<=r2) each(q,d)}}
  }
  function near(M,mask,r){const out=new Uint8Array(M.n); for(let i=0;i<M.n;i++) if(mask[i]) around(M,M.atoms[i],r,j=>{out[j]=1}); return out}
  const whole=(M,mask)=>{const out=new Uint8Array(M.n); for(const r of M.residues) if(r.atoms.some(i=>mask[i])) r.atoms.forEach(i=>{out[i]=1}); return out};
  function bondsOf(M){
    const adj=M.atoms.map(()=>[]);
    M.atoms.forEach((a,i)=>{const e=el(a); if(METAL.has(e)) return; const ra=R[e]??.8;
      around(M,a,2.6,(j,d2)=>{if(j<=i) return; const b=M.atoms[j], f=el(b); if(METAL.has(f)||e==="H"&&f==="H"||(a.model||0)!==(b.model||0)) return; const c=ra+(R[f]??.8)+.4; if(d2>.16&&d2<c*c){adj[i].push(j);adj[j].push(i)}})});
    return adj;
  }

  /* ---------------------------------------------------------------- selections */
  class Bad extends Error{}
  const FIELD={resid:"resid",resi:"resid",residue:"resid",resnum:"resid",resname:"resname",resn:"resname",chain:"chain",chains:"chain",c:"chain",name:"name",names:"name",atom:"name",element:"element",elem:"element",e:"element",index:"index",serial:"serial",id:"serial",model:"model",structure:"model"};
  const MACRO={all:()=>1,none:()=>0,protein:"protein",prot:"protein",nucleic:"nucleic",dna:"nucleic",rna:"nucleic",water:"water",waters:"water",solvent:"water",ion:"ion",ions:"ion",ligand:"ligand",ligands:"ligand",lig:"ligand",het:"ligand",organic:"ligand",
    backbone:1,bb:1,sidechain:1,sidechains:1,sc:1,hydrogen:1,hydrogens:1,h:1,heavy:1,noh:1,metal:1,metals:1,polar:1,charged:1,acidic:1,basic:1,hydrophobic:1,aromatic:1,helix:1,sheet:1,strand:1,loop:1,coil:1,picked:1,selected:1,sele:1,selection:1};
  const STOP=new Set(["and","or","not",")","(",",","&","|","!","within","around","same","byres","of",";"]);
  function lex(s){const out=[]; const re=/"[^"]*"|'[^' ]*'(?=[\s,)]|$)|[(),;&|!]|(?:<=|>=|<|>|==?)|[^\s(),;&|!<>=]+/g; let m; while((m=re.exec(s))) out.push(m[0]); return out}
  const RANGE=/^(-?\d+)(?:-|:|to)(-?\d+)$/i;
  function select(M,text,picked){
    const T=lex(String(text||"")), low=T.map(t=>t.toLowerCase()); let p=0; if(!T.length) throw new Bad("Say what to select, for example HIS 237, chain A or within 5 of ligand");
    const N=M.n, A=M.atoms, fresh=()=>new Uint8Array(N), ids=new Set(M.chains.map(c=>c.id.toUpperCase()).filter(Boolean)), names=new Set(M.residues.map(r=>r.resn));
    const byRes=fn=>{const o=fresh(); for(const r of M.residues) if(fn(r)) for(const i of r.atoms) o[i]=1; return o}, byAtom=fn=>{const o=fresh(); for(let i=0;i<N;i++) if(fn(A[i],i)) o[i]=1; return o};
    const wild=v=>{v=v.replace(/^["']|["']$/g,"").toUpperCase(); if(!/[*?]/.test(v)) return x=>x===v; const re=new RegExp("^"+v.replace(/[.+^${}()|[\]\\]/g,"\\$&").replace(/\*/g,".*").replace(/\?/g,".")+"$"); return x=>re.test(x)};
    function macro(w){
      const v=MACRO[w]; if(typeof v==="function") return byAtom(v); if(typeof v==="string") return byRes(r=>r.kind===v);
      const R=M.residues, res=i=>R[M.resOf[i]];
      switch(w){
        case "backbone": case "bb": return byAtom((a,i)=>res(i).kind==="protein"?BB.has(up(a.atom)):res(i).kind==="nucleic"&&NBB.test(up(a.atom).replace(/\*/g,"'")));
        case "sidechain": case "sidechains": case "sc": return byAtom((a,i)=>res(i).kind==="protein"?!BB.has(up(a.atom)):res(i).kind==="nucleic"&&!NBB.test(up(a.atom).replace(/\*/g,"'")));
        case "hydrogen": case "hydrogens": case "h": return byAtom(a=>/^[HD]$/.test(el(a))); case "heavy": case "noh": return byAtom(a=>!/^[HD]$/.test(el(a)));
        case "metal": case "metals": return byAtom(a=>METAL.has(el(a))); case "polar": return byRes(r=>r.one&&POLAR.includes(r.one)); case "charged": return byRes(r=>r.one&&CHARGED.includes(r.one)); case "acidic": return byRes(r=>r.one==="D"||r.one==="E"); case "basic": return byRes(r=>r.one==="K"||r.one==="R"||r.resn==="HIP"||r.resn==="HSP");
        case "hydrophobic": return byRes(r=>r.one&&HYDROPHOBIC.includes(r.one)); case "aromatic": return byRes(r=>r.one&&"FWYH".includes(r.one));
        case "helix": return byAtom(a=>a.ss==="h"); case "sheet": case "strand": return byAtom(a=>a.ss==="s"); case "loop": case "coil": return byAtom((a,i)=>res(i).kind==="protein"&&a.ss!=="h"&&a.ss!=="s");
        default: if(!picked) throw new Bad("Nothing is picked yet"); return picked.slice();
      }
    }
    function values(what){
      const L=[]; while(p<T.length&&!STOP.has(low[p])&&!FIELD[low[p]]&&!(MACRO[low[p]]&&L.length)){ if(low[p]==="to"&&L.length&&p+1<T.length){L[L.length-1]+="-"+T[p+1];p+=2;continue} L.push(...(what==="name"||what==="resname"&&names.has(up(T[p]))?[T[p]]:T[p].split("+").filter(Boolean)));p++ }
      if(!L.length) throw new Bad(`Say which ${{resid:"residue number",resname:"residue name",chain:"chain",name:"atom name",element:"element",index:"atom number",serial:"atom number",model:"structure"}[what]}`);
      return L;
    }
    const inNums=(L,what)=>{const ex=new Set(), rg=[], ic=new Set(); for(const v of L){let m; if((m=RANGE.exec(v))){const a=+m[1],b=+m[2]; rg.push([Math.min(a,b),Math.max(a,b)])}else if(/^-?\d+$/.test(v)) ex.add(+v); else if(what==="resid"&&/^-?\d+[A-Za-z]$/.test(v)) ic.add(v.toUpperCase()); else throw new Bad(`${v} is not a number`)} return (n,i)=>ex.has(n)||rg.some(r=>n>=r[0]&&n<=r[1])||ic.has(n+(i||""))};
    function field(f){
      const L=values(f);
      if(f==="resid"){const t=inNums(L,"resid"); return byRes(r=>t(r.resi,r.icode))} if(f==="index"){const t=inNums(L); return byAtom((a,i)=>t(i))} if(f==="serial"){const t=inNums(L); return byAtom(a=>t(a.serial))} if(f==="model"){const t=inNums(L); return byRes(r=>t(r.model+1))}
      const W=L.map(wild), any=x=>W.some(w=>w(x)); if(f==="resname") return byRes(r=>any(r.resn)||W.some(w=>w("HIS"))&&r.one==="H"); if(f==="chain") return byRes(r=>any(r.chain.toUpperCase())); if(f==="name") return byAtom(a=>any(up(a.atom))); return byAtom(a=>any(el(a)));
    }
    const OPS={"<":(a,b)=>a<b,">":(a,b)=>a>b,"<=":(a,b)=>a<=b,">=":(a,b)=>a>=b,"=":(a,b)=>a===b,"==":(a,b)=>a===b};
    /* the short forms: a number, a range, a residue name, both, one letter and a number, with a chain before */
    function short(t){
      let c=null, s=t.replace(/^["']|["']$/g,""), m=/^([A-Za-z0-9]{1,4}):(.*)$/.exec(s);
      if(m&&!(RANGE.test(s)&&!ids.has(m[1].toUpperCase()))){c=m[1].toUpperCase(); s=m[2]; if(!s) return byRes(r=>r.chain.toUpperCase()===c)}
      const on=r=>c==null||r.chain.toUpperCase()===c; let k;
      if((m=RANGE.exec(s))){const a=Math.min(+m[1],+m[2]), b=Math.max(+m[1],+m[2]); return byRes(r=>on(r)&&r.kind!=="water"&&r.resi>=a&&r.resi<=b)}
      if((m=/^(-?\d+)([A-Za-z]?)$/.exec(s))){const n=+m[1], ic=m[2].toUpperCase(); return byRes(r=>on(r)&&r.kind!=="water"&&r.resi===n&&(!ic||r.icode.toUpperCase()===ic))}
      k=up(s); if(names.has(k)||k==="HIS") return byRes(r=>on(r)&&(r.resn===k||k==="HIS"&&r.one==="H"));
      if(c==null&&ids.has(k)&&k.length<=2) return byRes(r=>r.chain.toUpperCase()===k);
      if((m=/^([A-Za-z][A-Za-z0-9+-]{0,4}?)[-_ ]?(\d+)$/.exec(s))){const rn=up(m[1]), n=+m[2], hit=byRes(r=>on(r)&&r.resi===n&&(r.resn===rn||rn==="HIS"&&r.one==="H"||rn.length===1&&r.one===rn)); if(hit.some(Boolean)||AA[rn]||rn.length===1&&/[ACDEFGHIKLMNPQRSTVWY]/.test(rn)) return hit}
      if(/[*?]/.test(s)){const w=wild(s); return byRes(r=>on(r)&&w(r.resn))}
      if(AA[k]||NUC.has(k)||WATER.has(k)||IONS.has(k)) return fresh();
      throw new Bad(`“${t}” is not a residue, a chain or a word known here`);
    }
    function prim(){
      if(p>=T.length) throw new Bad("Something is missing at the end"); const t=T[p], w=low[p];
      if(t==="("){p++; const v=or(); if(T[p]!==")") throw new Bad("A bracket is not closed"); p++; return v}
      if(w==="not"||t==="!"){p++; const v=prim(); for(let i=0;i<N;i++) v[i]=v[i]?0:1; return v}
      if(w==="within"||w==="around"){const d=parseFloat(T[p+1]); if(!(d>0)) throw new Bad("Say how far, for example within 5 of ligand"); if(d>40) throw new Bad("40 Å is as far as it goes"); p+=2; if(low[p]==="å"||low[p]==="a"&&low[p+1]==="of") p++; if(low[p]!=="of") throw new Bad("Say of what, for example within 5 of ligand"); p++; return near(M,prim(),d)}
      if(w==="byres"||w==="br."){p++; return whole(M,prim())}
      if(w==="same"){let q=p+1; if(low[q]==="residue"||low[q]==="chain"){const c=low[q]==="chain"; q++; if(low[q]==="as"){p=q+1; const v=prim(); if(!c) return whole(M,v); const on=new Set(); for(let i=0;i<N;i++) if(v[i]) on.add(M.residues[M.resOf[i]].model+"|"+M.residues[M.resOf[i]].chain); return byRes(r=>on.has(r.model+"|"+r.chain))}} throw new Bad("Write: same residue as (...)")}
      if((w==="b"||w==="beta"||w==="bfactor"||w==="plddt")&&OPS[T[p+1]]){const f=OPS[T[p+1]], v=parseFloat(T[p+2]); if(isNaN(v)) throw new Bad("Compare b with a number, for example b > 70"); p+=3; return byAtom(a=>f(+a.b||0,v))}
      if(FIELD[w]&&!(p+1>=T.length||STOP.has(low[p+1]))&&!(w.length===1&&!/^chain$/.test(FIELD[w])&&names.has(up(t)))){p++; return field(FIELD[w])}
      if(STOP.has(w)) throw new Bad(`“${t}” is in an odd place`);
      if(MACRO[w]&&!(w==="h"&&ids.has("H"))){p++; return macro(w)}
      p++; if(low[p]==="to"&&/^-?\d+$/.test(t)&&/^-?\d+$/.test(T[p+1]||"")){const v=short(t+"-"+T[p+1]); p+=2; return v}
      /* HIS 237: a name and the number after it are one residue */
      if(names.has(up(t))||AA[up(t)]) if(/^-?\d+$/.test(T[p]||"")&&!/^-?\d+$/.test(t)){const n=+T[p], rn=up(t), v=byRes(r=>r.resi===n&&(r.resn===rn||rn==="HIS"&&r.one==="H")); if(v.some(Boolean)){p++; return v}}
      if(/\+/.test(t)&&/^[\d+-]+$/.test(t)){const f=inNums(t.split("+").filter(Boolean),"resid"); return byRes(r=>f(r.resi,r.icode))}
      return short(t);
    }
    function and(){let v=prim(); while(p<T.length&&(low[p]==="and"||T[p]==="&"||low[p]==="within")){if(low[p]!=="within") p++; const w=prim();      /* "protein within 5 of ligand" */
      for(let i=0;i<N;i++) v[i]&=w[i]} return v}
    function or(){let v=and(); while(p<T.length&&T[p]!==")"){if(low[p]==="or"||T[p]==="|"||T[p]===","||T[p]===";"){p++; if(p>=T.length) break} const w=and(); for(let i=0;i<N;i++) v[i]|=w[i]} return v}
    const v=or(); if(p<T.length) throw new Bad("A bracket too many"); return v;
  }
  /* a mask of whole residues in words, for a layer or a file: "A:160 A:206-208 PET 301" */
  function say(M,mask){
    const R=M.residues.filter(r=>r.atoms.some(i=>mask[i])); if(!R.length) return "none"; const out=[], one=new Set(M.residues.map(r=>r.chain)).size<2; let i=0;
    while(i<R.length){const a=R[i]; let j=i; while(j+1<R.length&&R[j+1].chain===a.chain&&R[j+1].model===a.model&&R[j+1].resi===R[j].resi+1&&R[j+1].kind===a.kind) j++; const c=a.chain?a.chain+":":""; out.push(c+(j>i?a.resi+"-"+R[j].resi:a.resi)); i=j+1}
    return out.join(" ");
  }

  /* ---------------------------------------------------------------- measuring */
  const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z), sub=(a,b)=>[a.x-b.x,a.y-b.y,a.z-b.z], dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2], cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const angle=(a,b,c)=>{const u=sub(a,b),v=sub(c,b); return Math.acos(Math.max(-1,Math.min(1,dot(u,v)/(Math.hypot(...u)*Math.hypot(...v)))))*180/Math.PI};
  const dihedral=(a,b,c,d)=>{const u=sub(b,a),v=sub(c,b),w=sub(d,c),n=cross(u,v),m=cross(v,w); return Math.atan2(dot(cross(n,m),v)/Math.hypot(...v),dot(n,m))*180/Math.PI};
  const measure=L=>L.length===2?dist(...L):L.length===3?angle(...L):dihedral(...L);
  /* N, O, S or F of two different residues, near enough and pointing the right way to be a hydrogen bond, as far as atoms without hydrogens can tell */
  function contacts(M,a,b,max){
    const out=[], P=/^(N|O|S|F)$/, B=M.bonds, seen=new Set();
    for(let i=0;i<M.n;i++) if(a[i]&&P.test(el(M.atoms[i]))) around(M,M.atoms[i],max||3.5,(j,d2)=>{
      if(!b[j]||j===i||M.resOf[i]===M.resOf[j]||!P.test(el(M.atoms[j]))||d2<4) return; const k=Math.min(i,j)+"|"+Math.max(i,j); if(seen.has(k)) return; seen.add(k);
      const bent=(x,y)=>B[x].filter(z=>!/^[HD]$/.test(el(M.atoms[z]))).every(z=>angle(M.atoms[z],M.atoms[x],M.atoms[y])>80); if(!bent(i,j)||!bent(j,i)) return; out.push({i,j,d:Math.sqrt(d2)})});
    return out.sort((x,y)=>x.d-y.d);
  }

  /* ---------------------------------------------------------------- one structure on another */
  /* Horn's quaternion: P, Q lists of [x,y,z]; apply(p) puts a point of P on Q */
  function fit(P,Q){
    const n=P.length, c=L=>[0,1,2].map(k=>L.reduce((s,p)=>s+p[k],0)/n), a=c(P), b=c(Q), S=[[0,0,0],[0,0,0],[0,0,0]];
    for(let i=0;i<n;i++) for(let r=0;r<3;r++) for(let s=0;s<3;s++) S[r][s]+=(P[i][r]-a[r])*(Q[i][s]-b[s]);
    const [[xx,xy,xz],[yx,yy,yz],[zx,zy,zz]]=S, K=[[xx+yy+zz,yz-zy,zx-xz,xy-yx],[yz-zy,xx-yy-zz,xy+yx,zx+xz],[zx-xz,xy+yx,-xx+yy-zz,yz+zy],[xy-yx,zx+xz,yz+zy,-xx-yy+zz]], V=[[1,0,0,0],[0,1,0,0],[0,0,1,0],[0,0,0,1]];
    for(let sweep=0;sweep<60;sweep++){let off=0; for(let p=0;p<4;p++) for(let q=p+1;q<4;q++){off+=K[p][q]**2; if(Math.abs(K[p][q])<1e-14) continue; const t0=(K[q][q]-K[p][p])/(2*K[p][q]), t=Math.sign(t0||1)/(Math.abs(t0)+Math.sqrt(t0*t0+1)), co=1/Math.sqrt(t*t+1), si=t*co;
      for(let k=0;k<4;k++){const x=K[k][p],y=K[k][q]; K[k][p]=co*x-si*y; K[k][q]=si*x+co*y} for(let k=0;k<4;k++){const x=K[p][k],y=K[q][k]; K[p][k]=co*x-si*y; K[q][k]=si*x+co*y} for(let k=0;k<4;k++){const x=V[k][p],y=V[k][q]; V[k][p]=co*x-si*y; V[k][q]=si*x+co*y}} if(off<1e-20) break}
    let m=0; for(let i=1;i<4;i++) if(K[i][i]>K[m][m]) m=i; const [w,x,y,z]=V.map(r=>r[m]);
    const Rm=[[w*w+x*x-y*y-z*z,2*(x*y-w*z),2*(x*z+w*y)],[2*(x*y+w*z),w*w-x*x+y*y-z*z,2*(y*z-w*x)],[2*(x*z-w*y),2*(y*z+w*x),w*w-x*x-y*y+z*z]];
    const apply=p=>{const d=[p[0]-a[0],p[1]-a[1],p[2]-a[2]]; return Rm.map((r,k)=>r[0]*d[0]+r[1]*d[1]+r[2]*d[2]+b[k])};
    let s=0; for(let i=0;i<n;i++){const v=apply(P[i]); s+=(v[0]-Q[i][0])**2+(v[1]-Q[i][1])**2+(v[2]-Q[i][2])**2} return {apply,rmsd:Math.sqrt(s/n)};
  }
  /* which residue goes on which: the two chains whose sequences agree best, aligned (Needleman and Wunsch, 1 for a match) */
  function align(s,t){
    const n=s.length,m=t.length,W=m+1,F=new Int32Array((n+1)*W),B=new Uint8Array((n+1)*W); for(let i=1;i<=n;i++){F[i*W]=-i;B[i*W]=1} for(let j=1;j<=m;j++){F[j]=-j;B[j]=2}
    for(let i=1;i<=n;i++) for(let j=1;j<=m;j++){const d=F[(i-1)*W+j-1]+(s[i-1]===t[j-1]?4:-1),u=F[(i-1)*W+j]-2,l=F[i*W+j-1]-2; if(d>=u&&d>=l){F[i*W+j]=d}else if(u>=l){F[i*W+j]=u;B[i*W+j]=1}else{F[i*W+j]=l;B[i*W+j]=2}}
    const out=[]; let i=n,j=m,same=0; while(i>0&&j>0){const b=B[i*W+j]; if(b===1) i--; else if(b===2) j--; else{i--;j--; out.push([i,j]); if(s[i]===t[j]) same++}} return {pairs:out.reverse(),same,score:F[n*W+m]};
  }
  function superpose(M,moving,fixed){
    const chains=m=>M.chains.filter(c=>c.model===m).map(c=>{const L=c.res.map(i=>M.residues[i]).filter(r=>r.one&&r.names.includes("CA")).map(r=>({r,ca:M.atoms[r.atoms[r.names.indexOf("CA")]]})); return {c,L:L.slice(0,3000),seq:L.slice(0,3000).map(x=>x.r.one).join("")}}).filter(c=>c.L.length>=5);
    let best=null; for(const a of chains(moving)) for(const b of chains(fixed)){const x=align(a.seq,b.seq); if(!best||x.same>best.x.same) best={a,b,x}} if(!best||best.x.same<5) return null;
    let P=best.x.pairs.map(([i,j])=>[best.a.L[i].ca,best.b.L[j].ca].map(q=>[q.x,q.y,q.z])), all=P.length, f=null;
    for(let k=0;k<6;k++){f=fit(P.map(p=>p[0]),P.map(p=>p[1])); const d=P.map(p=>{const v=f.apply(p[0]); return Math.hypot(v[0]-p[1][0],v[1]-p[1][1],v[2]-p[1][2])}), cut=Math.max(2,2*f.rmsd), next=P.filter((p,i)=>d[i]<=cut); if(next.length===P.length||next.length<Math.max(5,all*.3)) break; P=next}
    f=fit(P.map(p=>p[0]),P.map(p=>p[1])); return {apply:f.apply,rmsd:f.rmsd,n:P.length,all,same:best.x.same,chains:[best.a.c.id,best.b.c.id]};
  }

  /* ---------------------------------------------------------------- files */
  const EXT={pdb:"pdb",ent:"pdb",pqr:"pqr",gro:"gro",xyz:"xyz",sdf:"sdf",mol:"sdf",mol2:"mol2",cif:"cif",mmcif:"cif"};
  function format(name,text){
    const e=(String(name).split(".").pop()||"").toLowerCase(); if(EXT[e]) return EXT[e]; if(/^(ATOM|HETATM|HEADER|CRYST1|MODEL)/m.test(text)) return "pdb"; if(/^data_/m.test(text)) return "cif"; if(/@<TRIPOS>/.test(text)) return "mol2"; if(/^\s*\d+\s*$/.test(text.split("\n")[1]||"")&&/^\s*\d+\S+\s+\S+\s*\d+/.test(text.split("\n")[2]||"")) return "gro";
    if(/^\s*\d+\s*$/.test(text.split("\n")[0]||"")) return "xyz"; if(/V[23]000/.test(text.slice(0,2000))) return "sdf"; return null;
  }
  function frames(text,fmt){
    if(fmt==="pdb"||fmt==="pqr") return Math.max(1,(text.match(/^MODEL/gm)||[]).length); if(fmt==="sdf") return Math.max(1,(text.match(/^\$\$\$\$/gm)||[]).length); if(fmt!=="gro"&&fmt!=="xyz") return 1;
    const L=text.split(/\r?\n/), n=parseInt(L[fmt==="gro"?1:0]); return n?Math.max(1,Math.floor(L.filter(l=>l.trim()).length/(n+(fmt==="gro"?3:2)))):1;
  }
  /* PDB columns, for structures that came in another format; only the atoms of a mask if there is one */
  function toPDB(atoms,mask){
    const f=(v,w,d)=>(Number.isFinite(v)?v:0).toFixed(d).padStart(w), out=[]; let n=0;
    atoms.forEach((a,i)=>{if(mask&&!mask[i]) return; n++; const e=el(a).slice(0,2); let nm=String(a.atom||e||"X").trim().slice(0,4); nm=nm.length<4&&e.length===1?" "+nm.padEnd(3):nm.padEnd(4); const rn=String(a.resn||"UNK").trim()||"UNK", ri=String((((a.resi|0)%10000)+10000)%10000).padStart(4);
      /* columns 17 to 21: the name of the residue, right-aligned to 20, or four letters that take the empty column too, and the chain in 22 */
      out.push((a.hetflag?"HETATM":"ATOM  ")+String(n%100000).padStart(5)+" "+nm+" "+(rn.length>=4?rn.slice(0,4):rn.padStart(3)+" ")+(String(a.chain||"").trim().slice(0,1)||" ")+ri+(String(a.icode||"").trim().slice(0,1)||" ")+"   "+f(a.x,8,3)+f(a.y,8,3)+f(a.z,8,3)+"  1.00"+f(typeof a.b==="number"?Math.max(-99,Math.min(999,a.b)):0,6,2)+"          "+e.padStart(2))});
    out.push("END"); return out.join("\n")+"\n";
  }
  return {AA,KINDS,METAL,one,el,up,model,select,say,near,whole,around,contacts,measure,dist,angle,dihedral,fit,align,superpose,format,frames,toPDB,Bad};
})();
