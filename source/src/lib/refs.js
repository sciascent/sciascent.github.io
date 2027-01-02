/* refs.js: references from a file of a reference manager. Refs.parse(text) reads BibTeX, BibLaTeX, RIS and PubMed's .nbib and
   gives [{title, authors, venue, year, doi, tags}], written the way the paper library writes them; [] if the text is none of these.
   Refs.fresh(list, papers) leaves out what the library has already, by DOI or by title. Pure: no storage, no network. */
const Refs=(()=>{
  const squash=s=>String(s??"").replace(/\s+/g," ").trim();
  /* ---------------- LaTeX to plain text ---------------- */
  const ACC={"`":"\u0300","'":"\u0301","^":"\u0302","~":"\u0303",'"':"\u0308","=":"\u0304",".":"\u0307",u:"\u0306",v:"\u030c",H:"\u030b",c:"\u0327",k:"\u0328",r:"\u030a",d:"\u0323",b:"\u0331"};
  const SYM={ss:"ß",o:"ø",O:"Ø",l:"ł",L:"Ł",ae:"æ",AE:"Æ",oe:"œ",OE:"Œ",aa:"å",AA:"Å",i:"i",j:"j",dh:"ð",DH:"Ð",th:"þ",TH:"Þ",textendash:"–",textemdash:"—",textquoteright:"’",textquoteleft:"‘",textregistered:"®",texttrademark:"™",textdegree:"°",textmu:"µ",
    alpha:"α",beta:"β",gamma:"γ",delta:"δ",epsilon:"ε",zeta:"ζ",eta:"η",theta:"θ",kappa:"κ",lambda:"λ",mu:"µ",nu:"ν",pi:"π",rho:"ρ",sigma:"σ",tau:"τ",phi:"φ",chi:"χ",psi:"ψ",omega:"ω",Delta:"Δ",Omega:"Ω",Sigma:"Σ",Phi:"Φ",Psi:"Ψ",Gamma:"Γ",times:"×",pm:"±",cdot:"·",rightarrow:"→",to:"→",leftrightarrow:"↔",sim:"~",approx:"≈",leq:"≤",geq:"≥",circ:"°",AA_:"Å",dots:"…",ldots:"…",LaTeX:"LaTeX",TeX:"TeX"};
  function plain(s){
    s=String(s??"").replace(/\r?\n/g," ").replace(/\\(url|href)\s*\{([^{}]*)\}/g,"$2");
    s=s.replace(/\\([`'^~"=.])\s*(?:\{\s*(\\?[A-Za-z])\s*\}|(\\[ij](?![A-Za-z]))|([A-Za-z]))/g,(m,a,x,y,z)=>{const c=(x||y||z).replace("\\","");return (c+ACC[a]).normalize("NFC")})
      .replace(/\\([uvHckrdb])(?:\s*\{\s*(\\?[A-Za-z])\s*\}|\s+([A-Za-z]))/g,(m,a,x,y)=>((x||y).replace("\\","")+ACC[a]).normalize("NFC"))
      .replace(/\\([A-Za-z]+)(?:\{\}|\s*(?=[^A-Za-z{])|\s+|$)/g,(m,w)=>SYM[w]!==undefined?SYM[w]:/^(?:textit|textbf|emph|textsc|mathrm|mathbf|mathit|mathsf|rm|it|bf|em|sc|ce|textsuperscript|textsubscript|text|mbox|hbox|small|noopsort|relax|protect|unskip)$/.test(w)?"":m.trim().slice(1)+" ")
      .replace(/\\([A-Za-z]+)(?=\{)/g,(m,w)=>SYM[w]!==undefined?SYM[w]:"")
      .replace(/\\([&%_$#{}])/g,(m,c)=>c==="{"?"\u0001":c==="}"?"\u0002":c==="$"?"\u0003":c).replace(/\\[,;:! ]/g," ").replace(/\\-/g,"").replace(/\\\\/g," ")
      .replace(/[_^]\{([^{}]*)\}/g,"$1").replace(/\$([^$]*)\$/g,(m,x)=>x.replace(/[_^]/g,"")).replace(/~/g," ").replace(/---/g,"—").replace(/--/g,"–").replace(/``|''/g,'"').replace(/[{}]/g,"")
      .replace(/\u0001/g,"{").replace(/\u0002/g,"}").replace(/\u0003/g,"$");
    return squash(s);
  }
  const marked=s=>squash(String(s??"").replace(/<\/?(?:i|b|em|strong|sub|sup|scp|span|p|jats:[a-z]+)\b[^>]*>/gi,"").replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&#(\d+);/g,(m,n)=>{try{return String.fromCodePoint(+n)}catch(_){return m}}));
  /* ---------------- people ---------------- */
  const initials=g=>squash(g).split(/[\s.]+/).filter(Boolean).map(x=>/^\p{Lu}{2,3}$/u.test(x)?[...x].map(c=>c+".").join(" "):x.split("-").filter(Boolean).map(y=>y[0].toUpperCase()+".").join("-")).join(" ");
  const PART=/^(?:von|van|der|den|de|del|della|di|da|dos|das|do|du|la|le|ten|ter|zu|zur|af|av|al|el|bin|ibn)$/i;
  function person(s){
    s=squash(s); if(!s||/^(?:others|et al\.?)$/i.test(s)) return "";
    if(s.includes(",")){const p=s.split(",").map(x=>x.trim()).filter(Boolean); if(p.length>2) return `${p[0]} ${p[1]}, ${initials(p[2])}`; return p[1]?`${p[0]}, ${initials(p[1])}`:p[0]}
    const w=s.split(" "); if(w.length===1) return s;
    let i=w.length-1; while(i>1&&PART.test(w[i-1])) i--; if(i===1&&PART.test(w[0])) i=0;
    return i?`${w.slice(i).join(" ")}, ${initials(w.slice(0,i).join(" "))}`:s;
  }
  const people=L=>L.map(person).filter(Boolean).join("; ");
  const doiIn=(...s)=>{for(const x of s){const m=/10\.\d{4,9}\/[^\s"<>{}]+/.exec(String(x??"")); if(m) return m[0].replace(/[.,;)\]]+$/,"").toLowerCase()} return ""};
  const yearIn=(...s)=>{for(const x of s){const m=/\b(1[5-9]\d\d|20\d\d)\b/.exec(String(x??"")); if(m) return m[1]} return ""};
  const words=s=>[...new Map(s.map(squash).filter(x=>x&&x.length<=60).map(x=>[x.toLowerCase(),x])).values()].slice(0,12);

  /* ---------------- BibTeX ---------------- */
  const MONTHS=Object.fromEntries("jan feb mar apr may jun jul aug sep oct nov dec".split(" ").map(m=>[m,m]));
  function bib(t){
    const out=[], macro={...MONTHS}; let i=0; const n=t.length, ws=()=>{while(i<n&&/\s/.test(t[i])) i++};
    /* one piece of a value: {…} with braces that match, "…", a number or the name of a @string */
    function piece(){
      ws(); if(t[i]==="{"){let d=0,s=i+1; for(;i<n;i++){const c=t[i]; if(c==="\\"){i++;continue} if(c==="{") d++; else if(c==="}"&&!--d) return t.slice(s,i++)} return null}
      if(t[i]==='"'){let d=0,s=++i; for(;i<n;i++){const c=t[i]; if(c==="\\"){i++;continue} if(c==="{") d++; else if(c==="}") d--; else if(c==='"'&&d<=0) return t.slice(s,i++)} return null}
      const s=i; while(i<n&&!/[\s,#}\)]/.test(t[i])) i++; const w=t.slice(s,i); return w?macro[w.toLowerCase()]??w:null;
    }
    function value(){let v=piece(); if(v==null) return null; for(;;){ws(); if(t[i]!=="#") return v; i++; const p=piece(); if(p==null) return v; v+=p}}
    while((i=t.indexOf("@",i))>=0){
      const m=/^@\s*([A-Za-z]+)\s*([{(])/.exec(t.slice(i,i+60)); if(!m){i++;continue}
      const type=m[1].toLowerCase(), at=i; i+=m[0].length;
      if(type==="comment"||type==="preamble"){i=at+m[0].length-1; if(t[i]==="{"){if(piece()==null) i=at+m[0].length} continue}
      if(type!=="string"){ws(); while(i<n&&!/[,})]/.test(t[i])) i++; if(t[i]===",") i++}
      const f={}; let good=true;
      for(;;){ws(); while(t[i]===","){i++;ws()} if(i>=n||t[i]==="}"||t[i]===")"){i++;break}
        const k=/^[^\s=,{}()"#]+/.exec(t.slice(i,i+80)); if(!k){good=false;break} i+=k[0].length; ws(); if(t[i]!=="="){good=false;break} i++;
        const v=value(); if(v==null){good=false;break} f[k[0].toLowerCase()]??=v}
      if(type==="string"){for(const k in f) macro[k]=f[k]; continue}
      const title=plain(f.title||f.booktitle); if(!good){const j=t.indexOf("\n@",at+1); i=j<0?n:j+1}                /* a brace is missing: on with the next entry */
      if(!title) continue;
      const ax=/arxiv/i.test(f.archiveprefix||f.eprinttype||f.journal||"")&&/(\d{4}\.\d{4,5})/.exec(f.eprint||f.journal||"");
      out.push({title,authors:String(f.author||f.editor||"").split(/\s+and\s+/i).map(x=>/^\s*\{[^{}]*\}\s*$/.test(x)?plain(x).replace(/[,;]/g," "):person(plain(x))).filter(Boolean).join("; "),
        venue:plain(f.journal||f.journaltitle||(f.title&&f.booktitle)||f.publisher||f.school||f.institution||f.howpublished||(ax?"arXiv":"")),year:yearIn(f.year,f.date),doi:doiIn(f.doi,f.url,f.note)||(ax?"10.48550/arxiv."+ax[1]:""),tags:words(plain(f.keywords||f.keyword||"").split(/[;,]/))});
    }
    return out;
  }

  /* ---------------- RIS and nbib: a tag on each line, and lines that go on ---------------- */
  function tagged(t){
    const out=[]; let r=null, last=""; const nbib=/^PMID\s*-/m.test(t)&&!/^TY\s{1,2}-/m.test(t);
    const all=(...k)=>k.flatMap(x=>r[x]||[]), one=(...k)=>all(...k)[0]||"";
    const end=()=>{if(!r) return; const title=marked(one("TI","T1","CT","BT")); if(title){
      const names=nbib?all("FAU").length?all("FAU"):all("AU").map(a=>a.replace(/\s+(\p{Lu}{1,3})$/u,", $1")):all("AU","A1");
      out.push({title:title.replace(/(?<!\.)\.$/,nbib?"":"."),authors:people(names.map(marked)),venue:marked(nbib?one("JT","TA"):one("JF","JO","T2","JA","J2","PB")),year:yearIn(...(nbib?[one("DP"),one("DEP")]:[one("PY"),one("Y1"),one("DA")])),
        doi:doiIn(...(nbib?all("LID","AID").filter(x=>/\[doi\]/.test(x)):[...all("DO","M3"),...all("UR","L3","N1")])),tags:words(nbib?all("OT"):all("KW"))})} r=null;last=""};
    for(const line of t.replace(/\r/g,"").split("\n")){
      const m=/^([A-Z][A-Z0-9]{1,3})\s{0,2}- ?(.*)$/.exec(line);
      if(m&&(m[1].length===2||nbib)){
        if(m[1]==="ER"){end();continue} if(m[1]==="TY"||m[1]==="PMID"){end();r={}} if(!r) r={};
        last=m[1]; (r[last]=r[last]||[]).push(m[2].trim());
      }else if(r&&last&&line.trim()&&(nbib?/^\s{4,}/.test(line):true)){const L=r[last]; L[L.length-1]+=" "+line.trim()}
    }
    end(); return out;
  }
  const isBib=t=>/@\s*[A-Za-z]+\s*[{(]\s*[^\s,{}]*\s*,[\s\S]*?=/.test(t), isTag=t=>/^TY {1,2}- ?\w/m.test(t)||/^PMID ?- ?\d/m.test(t);
  function parse(text){const t=String(text??"").replace(/^\uFEFF/,""); return isTag(t)?tagged(t):isBib(t)?bib(t):[]}
  /* ---------------- what is new ---------------- */
  const keyT=s=>String(s??"").normalize("NFD").replace(/[^\p{L}\p{N}]/gu,"").toLowerCase();
  function fresh(list,papers){
    /* a short title ("Editorial") is the same only with the same year and authors */
    const dois=new Set(), titles=new Set(), name=p=>{const k=keyT(p.title); return !k?"":k.length>14?k:`${k}|${p.year||""}|${keyT(p.authors)}`}, doi=p=>String(p.doi||"").trim().toLowerCase();
    const see=p=>{if(doi(p)) dois.add(doi(p)); if(name(p)) titles.add(name(p))};
    papers.forEach(see);
    return list.filter(p=>{if((doi(p)&&dois.has(doi(p)))||(name(p)&&titles.has(name(p)))) return false; see(p); return true});
  }
  return {parse,fresh,plain,person};
})();
