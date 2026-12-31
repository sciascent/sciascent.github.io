/* molstage.js: a molecule on the screen and the fingers on it, for the structure viewer and the QM/MM builder (put in by build.py
   after molkit.js and ribbon.js). It draws what it is told to, and says what was tapped or held; what that means is up to the page.

   const st=MolStage(element,{tap(i,e), twice(i), hold(i,x,y), turned()})       i: the atom nearest to the finger, or -1
       twice: a second tap at the same place, soon after the first (which tap() was told about); single() says when there is no such thing
   st.load(text,name,fmt)     one structure (all its frames); st.join(text,name,fmt) one more beside it; both give st.M (molkit.js)
   st.draw(layers,extras)     layers: [{mask,style,color,size,op}], drawn one over the other; extras: labels, dashes, balls
   st.look(mask,ms)           turns nothing, moves the camera to those atoms
   st.centre(i,ms)            puts an atom in the middle, no nearer and no farther; from then on it turns around that atom
   st.shift(dx,dy), st.turn(dx,dy), st.nearer(k)      what fingers, mouse and keys do, in pixels of the screen; st.hand is "turn" or "move"
   st.picture(width)          a PNG larger than the screen, with 600 dpi written in it */
const PAL=["#B9C0CC","#4FD8EB","#5FE08A","#F2D64B","#FF8AC2","#FFA45B","#B79BFF","#FF6F61","#F4F6FA","#6FA8FF"];
const ELEM={H:"#E8E8EC",D:"#E8E8EC",C:"#B9C0CC",N:"#6C8CFF",O:"#FF5D52",S:"#FFCB3D",P:"#FF9A3D",F:"#7BE07B",CL:"#5FD98A",BR:"#C26A4A",I:"#B06ACF",SE:"#FFB347",MG:"#8CE05F",CA:"#7FD6A0",ZN:"#9AA6D9",FE:"#E8883A",MN:"#B58CE0",CU:"#E0935A",NA:"#A98CFF",K:"#9C7BE8",CO:"#F090A0",NI:"#6FD07A",LI:"#CC80FF"};
const STYLES=[["cartoon","Cartoon"],["trace","Tube"],["stick","Sticks"],["ball","Ball and stick"],["line","Lines"],["sphere","Spheres"],["surface","Surface"]];
const COLORS=[["element","Element"],["ss","Helix and strand"],["spectrum","N to C"],["chain","Chain"],["model","Structure"],["b","B-factor"],["plddt","Confidence (pLDDT)"],["type","Kind of residue"],["one","One colour"]];
/* No 3D graphics (WebGL) in this browser: 3Dmol would stop halfway and leave every button of the page dead. It gets a context that draws
   nothing instead, so files open, and the sequence, what is picked and the measures are there; the stage says why there is no picture.
   False if there are 3D graphics after all, and something else is wrong */
function without3D(box){
  const c=document.createElement("canvas"), get=HTMLCanvasElement.prototype.getContext; let why=""; c.addEventListener("webglcontextcreationerror",e=>{why=e.statusMessage||""});
  if(get.call(c,"webgl2")||get.call(c,"webgl")) return false;
  const G=window.WebGL2RenderingContext||window.WebGLRenderingContext||{}, tell={getParameter:k=>k===7938?"WebGL 2.0":4096,getShaderParameter:()=>true,getProgramParameter:()=>true,getShaderInfoLog:()=>"",getProgramInfoLog:()=>"",getAttribLocation:()=>0,getError:()=>0,isContextLost:()=>false,checkFramebufferStatus:()=>36053};
  const blank=canvas=>new Proxy({canvas,drawingBufferWidth:300,drawingBufferHeight:150,...tell},{get:(t,k)=>k in t?t[k]:typeof k!=="string"?undefined:/^[A-Z][A-Z0-9_]*$/.test(k)?G[k]??0:/^(create|get)/.test(k)?()=>({}):()=>{}});
  const swap=(P,first)=>{const was=P.getContext; P.getContext=function(k,...a){if(!/webgl/.test(k)) return was.call(this,k,...a); if(!this._blank){if(first) was.call(this,first); this._blank=blank(this)} return this._blank}};
  swap(HTMLCanvasElement.prototype); if(window.OffscreenCanvas) swap(OffscreenCanvas.prototype,"2d");          // 3Dmol draws on one of these, and copies the empty picture from it
  box.querySelectorAll("canvas").forEach(x=>x.remove()); box.classList.add("flat");
  const p=document.createElement("p"); p.className="noglass"; p.setAttribute("role","note"); p.innerHTML="<b>No 3D graphics here</b>The browser cannot use WebGL on this device, so the structure is not drawn. The rest works: the sequence, what is picked, the measures."; if(why){const s=document.createElement("small"); s.textContent=why; p.append(s)}
  box.append(p); return true;
}
function MolStage(box,opt){
  "use strict";
  opt=opt||{}; const K=MolKit, css=n=>getComputedStyle(document.documentElement).getPropertyValue(n).trim(), num=h=>parseInt(String(h).slice(1),16);
  const bg=()=>st.back||css("--t-viewer")||"#000000";
  const st={M:null,models:[],frames:1,frame:0,back:"",viewer:null,hyd:"polar"};
  const make=()=>$3Dmol.createViewer(box,{backgroundColor:bg(),antialias:true,disableFog:false,nomouse:true}); let v;
  try{v=make()}catch(e){if(!without3D(box)) throw e; st.flat=true; v=make()}
  st.viewer=v; v.setBackgroundColor(bg());
  new MutationObserver(()=>{v.setBackgroundColor(bg()); if(st.last) st.draw(...st.last)}).observe(document.documentElement,{attributes:true,attributeFilter:["data-theme","data-mode"]});
  /* a colour of the design as #rrggbb, whatever way it is written there */
  const cv=document.createElement("canvas").getContext("2d"); const hex=(c,fb)=>{cv.fillStyle="#010203"; cv.fillStyle=c||fb; const x=cv.fillStyle; if(/^#/.test(x)) return x; const m=(x.match(/[\d.]+/g)||[]).map(Number); return m.length>2?"#"+m.slice(0,3).map(q=>Math.round(q).toString(16).padStart(2,"0")).join(""):fb};
  st.hex=hex;

  /* ---------------------------------------------------------------- structures */
  function take(){
    const all=[]; st.models.forEach((m,k)=>{m.off=all.length; const L=m.gl.selectedAtoms({}); L.forEach(a=>{a.model3=a.model; a.model=k; all.push(a)}); m.n=L.length}); st.M=K.model(all); box.classList.toggle("full",true);
    /* 3Dmol wants its own number of the model back; molkit goes by ours */
    all.forEach(a=>{a.model=a.model3; delete a.model3}); st.where=new Map(st.models.map((m,k)=>[m.gl.getID(),k])); return st.M;
  }
  const idx=a=>{const k=st.where.get(a.model); return k==null?-1:st.models[k].off+a.index};
  st.load=(text,name,fmt)=>{
    v.clear(); st.models=[]; st.M=null; bands=[]; over=[]; at=null; const n=K.frames(text,fmt), gl=n>1?v.addModelsAsFrames(text,fmt,{keepH:true}):v.addModel(text,fmt,{keepH:true}); if(!gl||!gl.selectedAtoms({}).length) throw new Error("There are no atoms in it");
    st.models=[{gl,name,fmt}]; st.frames=Math.max(1,v.getNumFrames?v.getNumFrames():1); st.frame=0; take(); return st.M;
  };
  /* nothing on the stage any more */
  st.clear=()=>{round++; cancelAnimationFrame(going); v.spin(false); v.removeAllLabels(); v.removeAllSurfaces(); v.clear(); box.classList.remove("full"); st.models=[]; st.M=null; st.last=null; st.seen=null; bands=[]; over=[]; at=null; hide=null; st.frames=1; st.frame=0; v.render()};
  st.join=(text,name,fmt)=>{const gl=v.addModel(K.frames(text,fmt)>1&&fmt==="pdb"?text.split(/^ENDMDL/m)[0]:text,fmt,{keepH:true}); if(!gl||!gl.selectedAtoms({}).length){if(gl) v.removeModel(gl); throw new Error("There are no atoms in it")} st.models.push({gl,name,fmt}); return take()};
  st.leave=k=>{const m=st.models[k]; if(!m||st.models.length<2) return; v.removeModel(m.gl); st.models.splice(k,1); return take()};
  /* a structure put somewhere else, as a whole */
  st.move=(k,apply)=>{const m=st.models[k]; m.gl.selectedAtoms({}).forEach(a=>{[a.x,a.y,a.z]=apply([a.x,a.y,a.z])}); st.M.moved()};
  st.goFrame=async i=>{await v.setFrame(i); st.frame=i; take()};
  /* the place of some atoms in every frame, for a measurement along a trajectory */
  st.along=I=>{const g=st.models[0]&&st.models[0].gl, f=g&&(g.frames||g.getFrames&&g.getFrames())||[]; return Array.from({length:st.frames},(_,k)=>f[k]&&f[k].length?I.map(i=>f[k][i]):null)};

  /* ---------------------------------------------------------------- colours */
  const TYPE={D:"#FF6F61",E:"#FF6F61",K:"#6FA8FF",R:"#6FA8FF",H:"#8FB6FF",S:"#5FE08A",T:"#5FE08A",N:"#5FE08A",Q:"#5FE08A",Y:"#5FE08A",C:"#F2D64B",G:"#D6DAE2",P:"#FFA45B"}, AF=b=>b>=90?"#2F6BFF":b>=70?"#6FC8F5":b>=50?"#F7D94C":"#FF8A4C";
  const mix=(a,b,t)=>{const A=num(a),B=num(b),c=s=>Math.round(((A>>s)&255)*(1-t)+((B>>s)&255)*t); return "#"+((1<<24)|(c(16)<<16)|(c(8)<<8)|c(0)).toString(16).slice(1)}, ramp=(S,t)=>{t=Math.max(0,Math.min(.9999,t))*(S.length-1); const i=Math.floor(t); return mix(S[i],S[i+1],t-i)};
  const RAIN=["#4B6BFF","#3EC8EE","#4FE08A","#F2D64B","#FF8A4C","#FF5D6E"];
  function paint(L){
    const M=st.M, [how,arg]=String(L.color||"element").split(":"), solid=["cartoon","trace"].includes(L.style), carbon=arg||(solid?"#AEB6C6":PAL[0]); let f;
    if(how==="one") f=()=>carbon;
    else if(how==="ss"){const h=mix(hex(css("--t-grad1"),"#4FD8EB"),"#C4CBD8",.28), s=mix(hex(css("--t-grad3"),"#B79BFF"),"#C4CBD8",.28), c="#98A1B2"; f=a=>a.ss==="h"?h:a.ss==="s"?s:c}
    else if(how==="chain"){const m=new Map(); M.chains.forEach((c,i)=>m.set(c.model+"|"+c.id,PAL[(i+1)%PAL.length])); f=(a,i)=>{const r=M.residues[M.resOf[i]]; return m.get(r.model+"|"+r.chain)||PAL[0]}}
    else if(how==="model") f=(a,i)=>PAL[(M.residues[M.resOf[i]].model+1)%PAL.length];
    else if(how==="spectrum"){const at=new Map(); M.chains.forEach(c=>{const R=c.res.filter(i=>["protein","nucleic"].includes(M.residues[i].kind)); R.forEach((i,k)=>at.set(i,R.length>1?k/(R.length-1):0))}); f=(a,i)=>ramp(RAIN,at.get(M.resOf[i])||0)}
    else if(how==="b"){let lo=Infinity,hi=-Infinity; for(let i=0;i<M.n;i++) if(L.mask[i]){const b=+M.atoms[i].b||0; if(b<lo) lo=b; if(b>hi) hi=b} if(!(hi>lo)) hi=lo+1; f=a=>ramp(RAIN,((+a.b||0)-lo)/(hi-lo))}
    else if(how==="plddt") f=a=>AF(+a.b||0);
    else if(how==="type") f=(a,i)=>TYPE[M.residues[M.resOf[i]].one]||"#AEB6C6";
    else f=a=>{const e=K.el(a); return e==="C"?carbon:solid?carbon:ELEM[e]||"#D07AE0"};
    const flat=["one","element"].includes(how); return a=>{const i=idx(a); if(i<0) return 0xffffff; const e=K.el(a); return num(!flat&&!solid&&L.style!=="surface"&&e!=="C"&&e!=="H"&&how!=="b"&&how!=="plddt"?ELEM[e]||f(a,i):f(a,i))};
  }

  /* ---------------------------------------------------------------- drawing */
  let round=0, bands=[], over=[];
  let hide=null;
  st.draw=(layers,extras)=>{
    const M=st.M; st.last=[layers,extras]; if(!M) return; const my=++round;
    v.setStyle({},{}); v.removeAllSurfaces(); Ribbon.clear(v,bands); bands=[]; const ribbons=[];
    const seen=st.seen=new Uint8Array(M.n), polarH=i=>M.bonds[i].some(j=>/^(N|O|S)$/.test(K.el(M.atoms[j]))), isH=i=>/^[HD]$/.test(K.el(M.atoms[i])); hide=null;
    if(st.hyd!=="all"&&M.atoms.some((a,i)=>isH(i))){hide=new Uint8Array(M.n); for(let i=0;i<M.n;i++) if(isH(i)&&!(st.hyd==="polar"&&polarH(i))) hide[i]=1}
    for(const L of layers){
      if(!L.mask) continue; const c=paint(L), s=L.size||1, solid=L.style==="cartoon"||L.style==="trace", mask=L.mask, sel={predicate:a=>{const i=idx(a); return i>=0&&!!mask[i]&&!(hide&&hide[i]&&!solid)}};
      for(let i=0;i<M.n;i++) if(mask[i]&&!(hide&&hide[i])) if(solid){if(/^(CA|N|C|P|C3')$/.test(String(M.atoms[i].atom))) seen[i]=1} else if(L.style!=="surface") seen[i]=2; else seen[i]=seen[i]||1;
      if(L.style==="surface"){
        /* made in the background; one that is overtaken by the next drawing is thrown away */
        const op=L.op??.8, S={opacity:op,colorfunc:c}; if(mask.some(Boolean)) try{Promise.resolve(v.addSurface($3Dmol.SurfaceType[M.n>12000?"VDW":"MS"],S,sel,sel)).then(id=>{if(my!==round) try{v.removeSurface(id)}catch(_){/* gone */} else v.render()}).catch(()=>{})}catch(e){if(opt.say) opt.say("That surface is too large for this device")} continue;
      }
      if(solid){ribbons.push({mask,style:L.style,size:s,op:L.op??1,color:c,soft:/^(spectrum|b)/.test(L.color||"")}); continue}
      v.addStyle(sel,L.style==="line"?{line:{colorfunc:c,linewidth:1.5*s}}:L.style==="sphere"?{sphere:{colorfunc:c,scale:.92*s}}:L.style==="ball"?{stick:{colorfunc:c,radius:.11*s},sphere:{colorfunc:c,scale:.25*s}}:{stick:{colorfunc:c,radius:.16*s}});
    }
    if(ribbons.length) bands=Ribbon.draw(v,M,ribbons);
    st.over(extras);
  };
  /* what lies over the layers: a glow around what is picked, lines and labels. It changes at every tap, and the layers stay as they are */
  st.over=extras=>{
    const M=st.M, E=extras||{}; if(!M) return; st.last=[(st.last||[[]])[0],E]; v.removeAllLabels(); Ribbon.clear(v,over); over=[]; const put=s=>{over.push(s); return s};
    if(E.halo){const col=mix(hex(css("--accent"),"#4FE8FF"),"#FFFFFF",.25); let n=0; const S=put(v.addShape({color:col,opacity:.55})), P=a=>({x:a.x,y:a.y,z:a.z}), on=i=>E.halo[i]&&!(hide&&hide[i]); for(let i=0;i<M.n&&n<700;i++) if(on(i)){n++; const a=M.atoms[i]; S.addSphere({center:P(a),radius:.36}); M.bonds[i].forEach(j=>{if(j>i&&on(j)) S.addCylinder({start:P(a),end:P(M.atoms[j]),radius:.29,fromCap:0,toCap:0})})}}
    (E.dashes||[]).forEach(d=>put(v.addCylinder({start:d.a,end:d.b,radius:d.r||.05,color:d.color||"#F2D64B",dashed:d.solid?false:true,dashLength:.18,gapLength:.14,fromCap:1,toCap:1})));
    (E.balls||[]).forEach(b=>put(v.addSphere({center:b.at,radius:b.r||.25,color:b.color||"#F2D64B",opacity:b.op??1})));
    const ink=lum(bg())<.5?"#F4F6FA":"#14161B";
    (E.labels||[]).slice(0,120).forEach(l=>v.addLabel(l.text,{position:l.at,fontSize:l.size||13,fontColor:l.color||(l.plain?ink:"#0B0D12"),backgroundColor:l.back||"#F2D64B",backgroundOpacity:l.plain?0:.92,borderThickness:0,inFront:true,alignment:l.align||"center",padding:l.plain?0:3}));
    v.render();
  };
  const lum=h=>{const n=num(hex(h,"#000000")); return (.3*((n>>16)&255)+.59*((n>>8)&255)+.11*(n&255))/255};
  st.dark=()=>lum(bg())<.5;
  /* what stands between the eye and what is looked at is cut away, more of it the closer one gets */
  const TAN=Math.tan(Math.PI/180*(v.fov||20)/2), half=()=>(v.CAMERA_Z-v.rotationGroup.position.z)*TAN, slab=v.setSlabAndFog; st.cut=true;
  v.setSlabAndFog=function(){const h=half(); if(st.cut){this.slabNear=-Math.max(4,h*(.55+.45*Math.max(0,Math.min(1,(h-14)/20)))); this.slabFar=Math.max(14,h*2.1)} else{this.slabNear=-Math.max(90,h*2); this.slabFar=Math.max(70,h*2.4)} return slab.call(this)};
  /* moves the camera to some atoms, or to all. They come to the middle of what no glass covers, and stay the point that everything turns around */
  let going=0, at=null;
  const glide=(put,ms)=>{
    cancelAnimationFrame(going); if(!ms||matchMedia("(prefers-reduced-motion:reduce)").matches){put(1); v.render(); return}
    const t0=performance.now(); put(0); const step=now=>{const t=Math.min(1,Math.max(0,(now-t0)/ms)); put(t); if(t<1) going=requestAnimationFrame(step); else v.render()}; going=requestAnimationFrame(step);
  };
  /* once more, for a screen with more or less free room, unless a finger has turned it since */
  st.again=ms=>{if(at) st.look(at[0]&&at[0].length===st.M.n?at[0]:null,ms,at[1])};
  st.look=(mask,ms,pad)=>{
    const M=st.M; if(!M) return; at=[mask,pad]; cancelAnimationFrame(going); const from=v.getView(), eye=v.lookingAt.clone(), W=box.clientWidth, H=box.clientHeight, f=opt.free?opt.free():{top:0,bottom:0}, side=f.right||0, free=Math.max(120,H-f.top-f.bottom), wide=Math.max(120,W-side);
    /* as they stand on the screen now: their middle, and how far back the eye must go to have them all in the free part */
    const want=mask&&mask.some(Boolean)?i=>mask[i]:st.seen&&st.seen.some(Boolean)?i=>st.seen[i]:()=>1, [,,,,x,y,z,w]=from, A=[[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]], lo=[1/0,1/0,1/0], hi=[-1/0,-1/0,-1/0]; let any=false;
    for(let i=0;i<M.n;i++) if(want(i)){any=true; const a=M.atoms[i]; for(let k=0;k<3;k++){const q=A[k][0]*a.x+A[k][1]*a.y+A[k][2]*a.z; if(q<lo[k]) lo[k]=q; if(q>hi[k]) hi[k]=q}} if(!any) return;
    const mid3=lo.map((l,k)=>(l+hi[k])/2), c=[0,1,2].map(j=>A[0][j]*mid3[0]+A[1][j]*mid3[1]+A[2][j]*mid3[2]), rx=(hi[0]-lo[0])/2+1.6, ry=(hi[1]-lo[1])/2+1.6, rz=(hi[2]-lo[2])/2, small=mask?5.5:3.5;
    const D=(Math.max(rx/(wide*.94),ry/(free*.94),Math.max(small,rz*.55)/Math.max(wide,free)*1.1)*H/TAN+rz*.45)/(pad||1);
    v.modelGroup.position.set(-c[0],-c[1],-c[2]); v.rotationGroup.position.z=v.CAMERA_Z-D; v.lookingAt.set(0,0,0); v.camera.lookAt(v.lookingAt); const dy=(f.bottom-f.top)/2; if(Math.abs(dy)>4||side) v.translate(-side/2,dy,0);
    const to=v.getView(), eye2=v.lookingAt.clone(), put=t=>{const q=v.getView(), k=t*t*(3-2*t), mid=(a,b)=>a+(b-a)*k; v.lookingAt.set(mid(eye.x,eye2.x),mid(eye.y,eye2.y),0); v.camera.lookAt(v.lookingAt); v.setView([0,1,2,3].map(i=>mid(from[i],to[i])).concat(q.slice(4)))};
    glide(put,ms);
  };
  st.view=x=>{if(x===undefined) return v.getView(); try{v.setView(x); v.render()}catch(_){/* of another version */}};

  /* ---------------------------------------------------------------- fingers */
  /* the atom under a finger: the nearest one drawn within reach, in front of the others. A bond can be missed by a fingertip, so the reach is generous */
  st.at=(x,y,reach,solo)=>{
    const M=st.M; if(!M) return -1; const I=[]; for(let i=0;i<M.n;i++) if(st.seen&&st.seen[i]) I.push(i); if(!I.length) return -1;
    const P=v.modelToScreen(I.map(i=>M.atoms[i])), q=v.getView(), [px,py,pz,,qx,qy,qz,qw]=q; reach=reach||26; const near=v.slabNear, cut=st.cut?-near:Infinity; let best=-1,bs=Infinity;
    P.forEach((p,k)=>{const d=Math.hypot(p.x-window.scrollX-x,p.y-window.scrollY-y); if(!(d<reach)) return; const a=M.atoms[I[k]], ax=a.x+px, ay=a.y+py, az=a.z+pz, z=2*(qx*qz-qw*qy)*ax+2*(qy*qz+qw*qx)*ay+(1-2*(qx*qx+qy*qy))*az; if(z>cut) return; const s=Math.max(0,d-6)-z*(st.seen[I[k]]===2?.4:.9)-(st.seen[I[k]]===2?(solo?26:14):0); if(s<bs){bs=s;best=I[k]}});
    return best;
  };
  /* The view is a point of the structure (minus modelGroup.position) that stands in the middle and that everything turns around, a turn, and a
     distance. All that a hand does is worked out from where they stood when it took hold, once for every picture that is drawn */
  const G=v.rotationGroup, far=()=>v.CAMERA_Z-G.position.z, away=d=>{G.position.z=v.adjustZoomToLimits(v.CAMERA_Z-d)}, perPx=d=>2*d*TAN/Math.max(1,box.clientHeight);
  const state=()=>({p:v.modelGroup.position.clone(),q:G.quaternion.clone(),d:far()});
  const slide=(s,x,y)=>{const q=s.q, a=q.x,b=q.y,c=q.z,w=q.w; v.modelGroup.position.set(s.p.x+(1-2*(b*b+c*c))*x+2*(a*b+c*w)*y, s.p.y+2*(a*b-c*w)*x+(1-2*(a*a+c*c))*y, s.p.z+2*(a*c+b*w)*x+2*(b*c-a*w)*y)};
  const spinBy=(s,dx,dy)=>{const l=dx/box.clientWidth, h=dy/box.clientHeight, n=Math.hypot(l,h); if(!n) return; const f=Math.sin(n*Math.PI)/n, Q=G.quaternion; Q.set(f*h,f*l,0,Math.cos(n*Math.PI)); Q.multiply(s.q)};
  st.hand="turn";
  st.shift=(dx,dy)=>{at=null; cancelAnimationFrame(going); const s=state(), u=perPx(s.d); slide(s,dx*u,-dy*u); v.show()};
  st.turn=(dx,dy)=>{at=null; cancelAnimationFrame(going); spinBy(state(),dx,dy); v.show()};
  st.nearer=k=>{at=null; cancelAnimationFrame(going); away(far()/k); v.show()};
  st.centre=(i,ms)=>{const a=st.M&&st.M.atoms[i]; if(!a) return; at=null; const f=v.modelGroup.position.clone(); glide(t=>{const k=t*t*(3-2*t); v.modelGroup.position.set(f.x+(-a.x-f.x)*k,f.y+(-a.y-f.y)*k,f.z+(-a.z-f.z)*k); v.show()},ms)};

  /* One finger or the left button turns it, or moves it while st.hand says so. Two fingers move it, and bring it nearer as they part: what is
     between them stays between them. The right and the middle button move it, and so does the left one with Shift or Ctrl. The wheel changes the
     distance. A tap picks, a second one centres, a finger that rests or a click of the right button asks what can be done */
  let down=null, rest=0, moved=false, grip=null, wait=null, due=0, one=null, after=0; const P=new Map();
  const mid=()=>{const L=[...P.values()].slice(0,2); return L.length>1?{x:(L[0].x+L[1].x)/2,y:(L[0].y+L[1].y)/2,r:Math.max(24,Math.hypot(L[0].x-L[1].x,L[0].y-L[1].y))}:{x:L[0].x,y:L[0].y,r:0}};
  const seize=how=>{const c=v.modelToScreen({x:-v.modelGroup.position.x,y:-v.modelGroup.position.y,z:-v.modelGroup.position.z}); grip={...mid(),how,s:state(),cx:c.x-window.scrollX,cy:c.y-window.scrollY}; box.style.cursor=how==="move"?"move":how==="turn"?"grabbing":""};
  const follow=()=>{
    due=0; if(!grip||!P.size) return; const m=mid(), s=grip.s;
    if(grip.how==="turn") spinBy(s,m.x-grip.x,m.y-grip.y);
    else{if(grip.r&&m.r) away(s.d*grip.r/m.r); const u0=perPx(s.d), u1=perPx(far()); slide(s,(m.x-grip.cx)*u1-(grip.x-grip.cx)*u0,-((m.y-grip.cy)*u1-(grip.y-grip.cy)*u0))}
    v.show();
  };
  const drop=()=>{if(due){cancelAnimationFrame(due); follow()} grip=null; box.style.cursor=st.hand==="move"?"move":""};
  const way=e=>e.pointerType==="mouse"&&(e.button===1||e.button===2||e.shiftKey||e.ctrlKey||e.metaKey)?"move":st.hand;
  for(const n of ["touchstart","touchmove","mousedown"]) box.addEventListener(n,e=>e.preventDefault(),{passive:false});
  box.addEventListener("pointerdown",e=>{
    if(e.button>2) return; if(e.isPrimary){P.clear(); drop()} cancelAnimationFrame(going); clearTimeout(rest); wait=null; P.set(e.pointerId,{x:e.clientX,y:e.clientY}); try{box.setPointerCapture(e.pointerId)}catch(_){/* a made-up one */}
    if(e.pointerType==="mouse"){try{window.focus(); const f=document.activeElement; if(f&&f!==document.body) f.blur()}catch(_){/* fine */}}
    if(P.size>1){moved=true; down=null; drop(); if(P.size===2) seize("both"); return}
    moved=false; grip=null; down={x:e.clientX,y:e.clientY,t:e.timeStamp,b:e.button,how:way(e)};          /* the time of the hand, not of this page, which may be busy drawing */
    /* a finger that rests. The timer can come before a lifted finger that is still waiting its turn, so when it is late it asks once more */
    if(e.button===0&&opt.hold&&e.pointerType!=="mouse"){const t=performance.now(), open=()=>{if(moved||!down) return; const d=down; down=null; one=null; opt.hold(st.at(d.x,d.y),d.x,d.y,true)}; rest=setTimeout(()=>{if(performance.now()-t>470) rest=setTimeout(open,60); else open()},430)}
  },true);
  box.addEventListener("pointermove",e=>{
    const p=P.get(e.pointerId); if(!p) return; if(e.pointerType==="mouse"&&!e.buttons){up(e); return} p.x=e.clientX; p.y=e.clientY;
    if(wait&&Math.hypot(p.x-wait.x,p.y-wait.y)>12){wait=null; seize(st.hand)}
    if(down&&!moved&&Math.hypot(p.x-down.x,p.y-down.y)>(e.pointerType==="mouse"?4:9)){moved=true; clearTimeout(rest); if(st.M){seize(down.how); if(e.pointerType==="mouse"){grip.x=down.x; grip.y=down.y}}}
    if(grip&&!due) due=requestAnimationFrame(follow);
  },true);
  const up=e=>{
    if(!P.has(e.pointerId)) return; const lift=e.type==="pointerup"; if(lift&&grip){const p=P.get(e.pointerId); p.x=e.clientX; p.y=e.clientY} clearTimeout(rest); drop(); P.delete(e.pointerId);
    if(P.size){if(P.size===1&&moved&&st.M) wait={...[...P.values()][0]}; else if(P.size===2) seize("both"); return} wait=null;
    const d=down, late=d?e.timeStamp-d.t:0; down=null; if(moved) at=null;
    if(lift&&d&&!moved&&d.b===0&&late<700){
      const mouse=e.pointerType==="mouse", i=st.at(d.x,d.y,mouse?14:26,opt.atoms&&opt.atoms()), again=one&&opt.twice&&d.t-one.t<(mouse?500:300)&&Math.hypot(d.x-one.x,d.y-one.y)<(mouse?6:24)&&!(opt.single&&opt.single());
      if(again){one=null; opt.twice(i)} else{one={t:e.timeStamp,x:d.x,y:d.y}; if(opt.tap) opt.tap(i,e)}
    } else one=null;
    if(lift&&d&&!moved&&d.b===1) st.centre(st.at(d.x,d.y,16),280);
    if(d&&d.b===2){if(moved) after=performance.now(); else if(d.ask) opt.hold(st.at(d.x,d.y,16),d.x,d.y,false)}
    if(opt.turned) opt.turned();
  };
  box.addEventListener("pointerup",up,true); box.addEventListener("pointercancel",up,true);
  /* the click of the right button comes when it goes down (Linux, macOS) or when it comes up (Windows); it opens nothing after a move */
  box.addEventListener("contextmenu",e=>{e.preventDefault(); e.stopPropagation(); if(e.pointerType==="touch"||!opt.hold) return; if(down&&down.b===2){down.ask=true; return} if(P.size||performance.now()-after<400) return; opt.hold(st.at(e.clientX,e.clientY,16),e.clientX,e.clientY,false)},true);
  box.addEventListener("auxclick",e=>e.preventDefault());
  box.addEventListener("wheel",e=>{e.preventDefault(); if(!st.M||!e.deltaY) return; const px=e.deltaY*(e.deltaMode===1?33:e.deltaMode===2?400:1); st.nearer(Math.exp(Math.max(-240,Math.min(240,px))*.0016*(e.ctrlKey?-4:1)))},{passive:false});
  /* the same from the keyboard: arrows move, with Shift they turn; + and - change the distance */
  st.key=e=>{
    if(!st.M||e.ctrlKey||e.metaKey||e.altKey) return false; const k={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if(k){if(e.shiftKey) st.turn(k[0]*22,k[1]*22); else st.shift(k[0]*32,k[1]*32)} else if(e.key==="+"||e.key==="=") st.nearer(1.15); else if(e.key==="-"||e.key==="_") st.nearer(1/1.15); else return false; e.preventDefault(); return true;
  };
  const FINE=matchMedia("(any-pointer:fine)").matches, TOUCH=navigator.maxTouchPoints>0||!FINE;
  const TELL=()=>TOUCH&&!FINE?["finger","One finger"]:FINE&&!TOUCH?["left button","The left button"]:["finger or the left button","One finger or the left button"];
  st.setHand=h=>{st.hand=h; box.style.cursor=h==="move"?"move":""; const b=$("#handBtn"); if(b) b.hidden=h!=="move"; if(opt.say) opt.say(TELL()[1]+(h==="move"?" moves it now":" turns it again"))};
  st.handItems=()=>[{icon:st.hand==="move"?"spin":"move",label:st.hand==="move"?"Turn it again":"Move instead of turning",sub:"With one "+TELL()[0],run:()=>st.setHand(st.hand==="move"?"turn":"move")},{icon:"info",label:"How to turn, move and centre",run:()=>st.help()}];
  if($("#handBtn")) $("#handBtn").addEventListener("click",()=>st.setHand("turn"));
  /* what a hand can do, on a sheet of its own; and in a line, for the first structure that is opened */
  st.help=()=>{
    let s=$("#p-hand"); if(!s){s=document.createElement("section"); s.className="mp"; s.id="p-hand"; s.setAttribute("aria-label","Turn, move and centre"); const kv=L=>`<div class="kvs hands">${L.map(([a,b])=>`<b>${a}</b><span>${b}</span>`).join("")}</div>`;
      s.innerHTML=`<header><h2>Turn, move and centre</h2><button class="ib" type="button" data-shut aria-label="Close">${ico("x")}</button></header>${TOUCH?`<h3>Fingers</h3>${kv([["Turn","One finger"],["Move","Two fingers, together"],["Zoom","Two fingers, apart or closer"],["Centre","Tap an atom twice"],["See all of it","Tap twice beside it"],["Options","Rest a finger on it"]])}`:""}${FINE?`<h3>Mouse</h3>${kv([["Turn","Left button"],["Move","Right or middle button, or Shift and the left one"],["Zoom","Wheel"],["Centre","Double-click an atom, or click it with the middle button"],["See all of it","Double-click beside it"],["Options","Right-click"]])}<h3>Keys</h3>${kv([["Move","Arrows"],["Turn","Shift and arrows"],["Zoom","+ and -"],["Centre what is picked, or all","C"]])}`:""}<p>It always turns around what is in the middle.</p>`; document.body.insertBefore(s,$("#toast"))}
    Sheets.open("p-hand");
  };
  st.tip=()=>{if(opt.say) opt.say(TOUCH?"Two fingers move it. Tap an atom twice to centre it":"The right button moves it. Double-click an atom to centre it")};
  const fitBox=()=>{v.resize(); v.render()}; window.addEventListener("resize",fitBox); new ResizeObserver(fitBox).observe(box);

  /* ---------------------------------------------------------------- a picture for a paper */
  const CRC=(()=>{const T=new Uint32Array(256); for(let n=0;n<256;n++){let c=n; for(let k=0;k<8;k++) c=c&1?0xEDB88320^(c>>>1):c>>>1; T[n]=c>>>0} return b=>{let c=~0; for(const x of b) c=T[(c^x)&255]^(c>>>8); return ~c>>>0}})();
  function dpi(b,n){const a=new Uint8Array(b), p=Math.round(n/.0254), c=new Uint8Array(21), d=new DataView(c.buffer); d.setUint32(0,9); c.set([112,72,89,115],4); d.setUint32(8,p); d.setUint32(12,p); c[16]=1; d.setUint32(17,CRC(c.subarray(4,17))); const o=new Uint8Array(a.length+21); o.set(a.subarray(0,33)); o.set(c,33); o.set(a.subarray(33),54); return o}
  st.picture=async(width,clear)=>{
    if(st.flat) throw new Error("There are no 3D graphics here to draw it with");
    const w=box.clientWidth, h=box.clientHeight, old=box.style.cssText, back=st.back, gl=box.querySelector("canvas"), can=Math.min(4096,(gl&&(gl.getContext("webgl2")||gl.getContext("webgl"))?.getParameter(3379))||4096), r=window.devicePixelRatio||1, k=Math.min(width||4016,can,can*w/h)/r/w, last=st.last; let uri="";
    try{box.style.cssText=old+`;inset:auto;left:0;top:0;width:${Math.round(w*k)}px;height:${Math.round(h*k)}px;visibility:hidden`; if(clear) v.setBackgroundColor(num(hex(bg(),"#000000")),0); v.resize();
      /* labels keep the share of the picture they have on the screen */
      if(last&&(last[1]||{}).labels) st.draw(last[0],{...last[1],labels:last[1].labels.map(l=>({...l,size:(l.size||13)*k}))}); await new Promise(q=>setTimeout(q,60)); v.render(); uri=v.pngURI()}
    finally{box.style.cssText=old; st.back=back; v.setBackgroundColor(bg()); v.resize(); if(last) st.draw(...last)}
    const s=atob(uri.split(",")[1]), b=new Uint8Array(s.length); for(let i=0;i<s.length;i++) b[i]=s.charCodeAt(i); return new Blob([dpi(b.buffer,600)],{type:"image/png"});
  };
  return st;
}
/* ---- sheets, notices, files: the same in both pages ---- */
const $=(s,r)=>(r||document).querySelector(s), $$=(s,r)=>[...(r||document).querySelectorAll(s)];
const esc=s=>String(s??"").replace(/[&<>"']/g,m=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[m])), ico=n=>`<i class="i i-${n}" aria-hidden="true"></i>`;
let _tt=0; function toast(t){const e=$("#toast"); e.textContent=t; e.classList.add("show"); clearTimeout(_tt); _tt=setTimeout(()=>e.classList.remove("show"),2800)}
function saveFile(name,data){
  try{const ext=(name.split(".").pop()||"").toLowerCase(), type={png:"image/png",csv:"text/csv",json:"application/json"}[ext]||"text/plain", b=data instanceof Blob?data:new Blob([data],{type:type+";charset=utf-8"}), u=URL.createObjectURL(b), a=document.createElement("a"); a.href=u; a.download=name; a.style.display="none"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(u),10000); toast("Saved to Downloads")}catch(_){toast("Couldn't save the file")}
}
/* one sheet at a time; opening one closes the other */
const Sheets={
  open(id){Sheets.close(true); const p=$("#"+id); if(!p) return; p.classList.add("open"); $$(`[data-sheet="${id}"]`).forEach(b=>b.setAttribute("aria-pressed","true")); if(Sheets.on[id]) Sheets.on[id](); p.scrollTop=0; if(Sheets.moved) Sheets.moved()},
  close(quiet){const was=Sheets.any(); $$(".mp.open").forEach(p=>p.classList.remove("open")); $$("[data-sheet]").forEach(b=>b.setAttribute("aria-pressed","false")); if(was&&quiet!==true&&Sheets.moved) Sheets.moved()},
  is:id=>$("#"+id).classList.contains("open"), any:()=>!!$(".mp.open"), on:{},
  wire(){document.addEventListener("scroll",e=>{const p=e.target; if(p.classList&&p.classList.contains("mp")) p.classList.toggle("sc",p.scrollTop>4)},{capture:true,passive:true});
    document.addEventListener("click",e=>{const b=e.target.closest("[data-sheet]"); if(b&&!b.disabled){if(Sheets.is(b.dataset.sheet)) Sheets.close(); else Sheets.open(b.dataset.sheet)} else if(e.target.closest("[data-shut]")) Sheets.close()});
    document.addEventListener("keydown",e=>{if(e.key==="Escape"&&Sheets.any()&&!document.querySelector("dialog[open]")) Sheets.close()})}
};
/* the last files that were open, on this device only (Main lists them too) */
const Recent={
  db(){return new Promise((ok,no)=>{let r; try{r=indexedDB.open("structviewer",1)}catch(e){no(e);return} r.onupgradeneeded=()=>r.result.createObjectStore("files",{keyPath:"name"}); r.onsuccess=()=>ok(r.result); r.onerror=()=>no(r.error)})},
  async all(){try{const d=await Recent.db(); const L=await new Promise(ok=>{const q=d.transaction("files").objectStore("files").getAll(); q.onsuccess=()=>ok(q.result); q.onerror=()=>ok([])}); d.close(); return L.sort((a,b)=>b.at-a.at)}catch(_){return []}},
  async add(name,fmt,text){if(text.length>25e6) return; try{const d=await Recent.db(), t=d.transaction("files","readwrite"), s=t.objectStore("files"); s.put({name,fmt,text,at:Date.now(),size:text.length}); const q=s.getAll(); q.onsuccess=()=>q.result.sort((a,b)=>b.at-a.at).slice(8).forEach(x=>s.delete(x.name)); t.oncomplete=()=>d.close()}catch(_){/* no room: it is open all the same */}},
  async drop(name){try{const d=await Recent.db(), t=d.transaction("files","readwrite"); t.objectStore("files").delete(name); await new Promise(r=>{t.oncomplete=r;t.onerror=r}); d.close()}catch(_){/* gone */}}
};
const sizeOf=b=>b<1e6?Math.max(1,Math.round(b/1e3))+" KB":(b/1e6).toFixed(1)+" MB", agoOf=t=>{const m=(Date.now()-t)/6e4; return m<2?"just now":m<60?Math.round(m)+" min ago":m<1440?Math.round(m/60)+" h ago":m<2880?"yesterday":new Date(t).toLocaleDateString("en-GB",{day:"numeric",month:"short"})};
const plural=(n,w,p)=>`${Number(n).toLocaleString("en-GB")} ${n===1?w:p||w+"s"}`;
