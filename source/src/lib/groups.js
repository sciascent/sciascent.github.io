/* groups.js: things that belong together, under one heading. build.py puts it in suite-link.js, so every app has it as Groups.

   Groups.similar(items, text, level)   sorts items by what their names share. text(item) gives [name, path]
                                        level 0 finds the size of groups by itself, -1 and less smaller ones, +1 larger ones
     -> [{key, title, items}], those that share nothing with another in one group with the key "" at the end
   Groups.by(items, fn)                 sorts them by a value: fn(item) gives [key, title]
   Groups.on(get, none, order), when(get), doneLast(way, done)   ways for a list, by a text or by time
   Groups.fold(key, {...})              a list in groups that open and close; see below
   What a name is made of: words that say which one of a series it is (replica 2, window_12, r3, a number), words that name a
   variant (a mutation such as D52N, or a word with a number in it such as lig4), and the rest. Names are the same series when
   only the first kind differs, relatives when the second kind does too. */
const Groups=(()=>{
  const SERIES=/^(r|rep|reps|replica|replicas|replicate|repeat|run|seg|segment|part|step|steps|try|attempt|copy|no|nr|v|ver|win|window|umbrella|img|image|frame|traj|seed|batch|chunk|lambda|walker|stage|job|array|task|conf|snapshot|cycle|iter|gen|restart|cont|continue|continued|extend|ext)\.?$/i;
  const NUM=/^\d+([.,]\d+)?(st|nd|rd|th)?$/, SERNUM=/^(r|rep|replica|run|seg|segment|part|step|try|copy|v|win|window|w|img|image|frame|traj|seed|batch|chunk|lambda|l|walker|stage|job|n|no|t|c|s|gen|iter|cycle|cont|ext)[-.]?\d+[a-z]?$/i;
  const MUT=/^[ACDEFGHIKLMNPQRSTVWY]\d{1,4}[ACDEFGHIKLMNPQRSTVWYX*]$/i, WT=/^(wt|wild|wildtype|native|apo|holo|mutant|mut)$/i;
  const UNIT=/^\d+([.,]\d+)?(ns|ps|us|µs|fs|k|kcal|kj|bar|atm|m|mm|mM|nm|a|å|x|d|h|gpu|gpus|node|nodes|core|cores)$/i;
  const EMPTY=/^(md|job|run|test|prod|production|equil|eq|equilibration|em|min|minimisation|minimization|npt|nvt|heat|heating|sim|simulation|slurm|script|sbatch|submit|start|gmx|gromacs|amber|cp2k|namd|gaussian|orca|g16|unnamed|calculation|untitled|wrap|bash)$/i;
  const low=s=>String(s??"").toLowerCase();
  /* [{t: text, k: "" | series | variant, from, to}] */
  function words(name){
    const out=[]; let m; const re=/[A-Za-zÀ-ÿα-ωΑ-Ω0-9*+µΔ]+(?:[.,]\d+(?=[^A-Za-z0-9]|$))?/g;
    while((m=re.exec(name))) out.push({t:m[0],k:"",from:m.index,to:m.index+m[0].length});
    out.forEach((w,i)=>{const p=out[i-1];
      if(NUM.test(w.t)||UNIT.test(w.t)||SERNUM.test(w.t)&&!MUT.test(w.t)){w.k="series"; if(p&&NUM.test(w.t)&&SERIES.test(p.t)&&!p.k) p.k="series"}
      else if(p&&NUM.test(p.t)&&/^(k|c|ns|ps|fs|us|µs|bar|atm|nm|kcal|mol|mM|gpus?|nodes?|cores?)$/i.test(w.t)) w.k="series";
      else if(MUT.test(w.t)||WT.test(w.t)) w.k="variant"; else if(/\d/.test(w.t)) w.k="variant"});
    if(out.length>1&&SERIES.test(out[out.length-1].t)&&!out[out.length-1].k) out[out.length-1].k="series";
    return out;
  }
  const stem=t=>MUT.test(t)||WT.test(t)?"":low(t).replace(/[\d.,]+/g,"");
  /* level 1: the same but for the series; 2: mutations aside too; 3: words with numbers count as the word; 4: the first half of what is left */
  const counts=(W,level)=>W.filter(w=>w.k!=="series"&&!(level>=2&&(MUT.test(w.t)||WT.test(w.t))));
  function keyOf(W,level){
    const L=counts(W,level); if(level<=1) return L.map(w=>low(w.t)).join(" ");
    let K=L.map(w=>level>=3?stem(w.t):low(w.t)).filter(Boolean);
    if(level>=4) K=K.slice(0,Math.max(1,Math.ceil(K.length/2))); if(level>=5) K=K.slice(0,1);
    return K.join(" ");
  }
  function similar(items,text,level){
    const n=items.length, raw=items.map(x=>text(x)), same={};
    raw.forEach(([a,p])=>{const k=low(a); (same[k]=same[k]||new Set()).add(low(p))});
    /* a name that says nothing (md, prod, or one that many folders use) leaves it to the folder */
    const P=raw.map(([a,p])=>String(p||"").replace(/\/+$/,"").split("/").filter(Boolean)), all=P.filter(x=>x.length);
    let head=0; if(all.length>1) while(all.every(x=>x.length>head+1&&x[head]===all[0][head])) head++;
    const name=raw.map(([a],i)=>{const W=words(String(a||"")), dull=!W.some(w=>w.k!=="series"&&!EMPTY.test(w.t));
      if((dull||(same[low(a)].size>2))&&P[i].length>head) return P[i].slice(head).slice(-4).join(" / "); return String(a||"")});
    /* a name that is only a number in a series (run_08, 12) goes with the others of that series */
    const W=name.map(words), at=l=>{const m=new Map(); W.forEach((w,i)=>{const k=keyOf(w,l)||"#"+low(name[i]).replace(/\d+/g,""); if(!m.has(k)) m.set(k,[]); m.get(k).push(i)}); return m};
    const L=[1,2,3,4,5].map(at), many=m=>[...m.values()].filter(x=>x.length>1).length, alone=m=>[...m.values()].filter(x=>x.length===1).length;
    /* the finest level that leaves few enough groups to look through */
    let pick=L.findIndex(m=>many(m)+alone(m)/2<=Math.max(4,Math.sqrt(n)*1.3)); if(pick<0) pick=3; pick=Math.max(0,Math.min(4,pick+(+level||0)));
    /* who is left alone looks for relatives one level further */
    const groups=[...L[pick].entries()].filter(([,I])=>I.length>1).map(([k,I])=>({key:k,I})), rest=[...L[pick].values()].filter(I=>I.length===1).map(I=>I[0]), lone=[];
    for(const i of rest){
      let g=null; for(let l=pick+1;l<Math.min(L.length-1,pick+3)&&!g;l++){const k=keyOf(W[i],l); g=k&&groups.find(x=>x.I.some(j=>keyOf(W[j],l)===k))||null}
      if(g) g.I.push(i); else lone.push(i);
    }
    const out=groups.map(g=>({key:g.key,title:named(titleOf(g.I.map(i=>name[i]),g.I.map(i=>W[i])),g.I.map(i=>name[i])),items:g.I.sort((a,b)=>a-b).map(i=>items[i])}));
    if(lone.length) out.push({key:"",title:out.length?"On their own":"",items:lone.sort((a,b)=>a-b).map(i=>items[i])});
    return out;
  }
  /* "run" says nothing about run_08, run_09 and the rest: then the first and the last name do */
  function named(t,names){
    if(!words(t).every(w=>w.k==="series"||EMPTY.test(w.t))) return t;
    const N=[...new Set(names)].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})); return N.length>1?`${N[0]} to ${N[N.length-1]}`:t;
  }
  /* what the names share, written the way the first one writes it: "lysozyme E35Q/D52N lig4 open". Where they differ, up to
     three ways of it are named */
  function titleOf(names,W){
    const row=L=>L.every(w=>w.length===L[0].length)?L:null, all=row(W), F=all||row(W.map(w=>counts(w,1)))||row(W.map(w=>counts(w,2)));
    let out="", last=null;
    const put=(w,t)=>{const gap=last?names[0].slice(last.to,w.from):""; out+=(out?(/[A-Za-z0-9]/.test(gap)?" ":gap||" "):"")+t; last=w};
    (F?F[0]:W[0]).forEach((w,i)=>{
      if(!F){if(W.every(x=>x.some(y=>low(y.t)===low(w.t)))&&w.k!=="series") put(w,w.t); return}
      const seen=[]; F.forEach(x=>{if(!seen.some(s=>low(s)===low(x[i].t))) seen.push(x[i].t)});
      const p=i&&NUM.test(F[0][i-1].t)&&new Set(F.map(x=>low(x[i-1].t))).size>1;      /* the K of 300 K and 310 K goes with the number */
      if(w.k==="series"){if(seen.length===1&&!p&&!(NUM.test(F[0][i+1]?.t||"")&&new Set(F.map(x=>low(x[i+1].t))).size>1)) put(w,w.t); return}
      if(seen.length<=3) put(w,seen.join("/")); else if(stem(w.t)&&F.every(x=>stem(x[i].t)===stem(w.t))) put(w,w.t.replace(/\d+.*$/,"")+"…");
    });
    out=out.replace(/[\s,;:_./()-]+$/,"").replace(/^[\s,;:_./()-]+/,"").replace(/_/g," ").replace(/\(\s*\)/g,"").replace(/\s+/g," ").trim();
    return out||names[0];
  }
  function by(items,fn){
    const m=new Map(); for(const x of items){const [k,t]=fn(x); if(!m.has(k)) m.set(k,{key:k,title:t,items:[]}); m.get(k).items.push(x)}
    return [...m.values()];
  }
  const e=s=>String(s??"").replace(/[&<>"']/g,m=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[m]));

  /* ways of grouping that many lists use. on: by a text, what has none at the end; order: the texts in the order they come in.
     when: by how long ago (get gives ms), the last days first, then month by month */
  const on=(get,none,order)=>L=>by(L,x=>{const t=String(get(x)??"").trim(); return [low(t),t||none]}).sort((a,b)=>!a.key-!b.key||(order?order.indexOf(a.title)-order.indexOf(b.title):0)||a.title.localeCompare(b.title,undefined,{numeric:true}));
  const when=get=>L=>{const now=new Date(), start=new Date(now.getFullYear(),now.getMonth(),now.getDate()-6).getTime(), year=now.getFullYear();
    return by(L,x=>{const t=+get(x)||0, d=new Date(t); if(!t||isNaN(d)) return ["","No date"]; if(t>=start) return ["9999","Last 7 days"]; const y=d.getFullYear(), m=d.getMonth();
      return y<year-1?[String(y),String(y)]:[`${y}-${String(m+1).padStart(2,"0")}`,d.toLocaleDateString("en-GB",{month:"long",year:"numeric"})]}).sort((a,b)=>b.key.localeCompare(a.key))};

  /* what is done goes in a group of its own at the end, however the rest is grouped */
  const doneLast=(way,done)=>(L,level)=>{const D=L.filter(done); return [...way(L.filter(x=>!done(x)),level),...(D.length?[{key:"done",title:"Done",items:D}]:[])]};

  /* ---------------- a list in groups that open and close ----------------
     const F=Groups.fold(key,{
       ways:{id:[word, explanation, list=>groups, "seen"?]},   the first that makes more than one group is used until one is picked;
                                                      "seen": the groups follow the order of the list instead of their own
       many:3,      so many things or fewer are simply shown. More are folded: a line for each group, also if it is the only one
       each:true,   every group keeps its line, also when there are many with one thing in them
       min:1,       a group with fewer things than this gets no line: its things stay as they are, or share one ("Others")
       cap:30,      so many of an open group are drawn, the rest after a tap
       noun,        "papers", for the menu that asks how to group them
       sub(g), name(x), parts(g), right(g), icon(g)    what a heading says: a line of its own, names of what is in it while it is folded, a bar, a number
       raw:true, fixed:true   for the rows of a card: no pane of its own, and one way only (or the first that is given)
       body(items,card,g)     what is in an open group, if not a list of cards
       menu(g)      what a heading offers when it is held; save: with it, the things of a group can be put in a project
       render       draws the page again });
     F.html(items,card,{all,query})   the groups are made of all, and show those of items
     F.bar(more)                      "Grouped by ...", and open all; to be asked for after html()
     Everything starts folded. How things are grouped is remembered; what was opened only until the app is closed, or for a few
     hours, so that it is tidy again the next time. Two things open by themselves: what was just added, and what a search finds
     if it is little. */
  const ALL=new Map(), NONE=["nothing","One list",L=>[{key:"*",title:"",items:L}]];
  const stored=(st,k)=>{try{const v=JSON.parse(st.getItem(k)||"null"); return v&&typeof v==="object"&&!Array.isArray(v)?v:{}}catch(_){return {}}}, keep=(st,k,v)=>{try{st.setItem(k,JSON.stringify(v))}catch(_){/* only a convenience */}};
  const HOURS=3*36e5, clear=x=>{for(const k in x) delete x[k]};
  function fold(key,o){
    let F=ALL.get(key); if(F){F.o={...F.o,...o}; return F}
    const v=stored(localStorage,key), was=stored(sessionStorage,key+".open"), open=Date.now()-(+was[" t"]||0)<HOURS?was:{}, more=new Set(); let asked="", now="", groups=[];
    const W=()=>F.o.fixed?F.o.ways:{...F.o.ways,none:NONE}, many=()=>F.o.many??3;
    const pickFor=L=>{const w=W(), ids=Object.keys(w), get=k=>[k,w[k][2](L,F.level)]; if(w[F.by]) return get(F.by); let one=null; for(const k of ids){if(k==="none") continue; const r=get(k); if(r[1].length>1) return r; one=one||r} return one||get("none")};
    const put=()=>{open[" t"]=Date.now(); keep(sessionStorage,key+".open",Object.fromEntries(Object.entries(open).filter(([k])=>k[0]!=="?").slice(-300)))};
    const list=(L,card,g)=>{
      const cap=F.o.cap??30, id=now+"|"+g.key, S=more.has(id)||L.length<=cap+4?L:L.slice(0,cap), tag=`data-fk="${e(key)}" data-g="${e(g.key)}"`;
      const html=F.o.body?F.o.body(S,card,g):F.o.raw?S.map(card).join(""):`<div class="list">${S.map(card).join("")}</div>`;
      if(html.includes('class="ghd"')) return html;       /* groups in the group: they have all of it */
      return html+(S.length<L.length?`<button type="button" class="gmo" data-gmore ${tag}>Show ${L.length-S.length} more</button>`:"")+(g.title&&S.length>5?`<button type="button" class="gmo" data-gend ${tag}>Fold ${e(g.title.length>40?"this group":g.title)}</button>`:"");
    };
    const names=g=>{const n=!g.on&&F.o.name, L=n?[...new Set(g.vis.map(n).filter(Boolean))]:[]; return e(L.slice(0,4).join(", "))};
    const head=g=>{const sub=[F.o.sub?F.o.sub(g):"",names(g)].filter(Boolean).join(", "), P=F.o.parts?F.o.parts(g):null, ic=F.o.icon?F.o.icon(g):"", r=F.o.right?F.o.right(g):null;
      return `<button type="button" class="ghd" data-fk="${e(key)}" data-g="${e(g.key)}" aria-expanded="${g.on}">${ic}<span class="gt"><b>${e(g.title)}</b>${sub?`<small>${sub}</small>`:""}${P&&P.length?`<span class="gbr" aria-hidden="true">${P.map(([c,n])=>`<i style="--c:${c};flex:${n}"></i>`).join("")}</span>`:""}</span><em>${r??(g.vis.length<g.items.length?`${g.vis.length} of ${g.items.length}`:g.vis.length>1||!F.o.raw?g.vis.length:"")}</em><i class="i i-chev"></i></button>`};
    F={key,o,by:typeof v.by==="string"?v.by:"",level:Math.max(-3,Math.min(4,+v.level||0)),just:"",
      get groups(){return groups}, get way(){return now},
      save(){keep(localStorage,key,{by:F.by,level:F.level})},
      html(L,card,x){
        x=x||{}; const all=x.all||L, q=String(x.query||""), few=L.length<=many(); if(q!==asked){asked=q; for(const k in open) if(k[0]==="?") delete open[k]}
        if(open[" t"]&&Date.now()-open[" t"]>HOURS) clear(open);
        groups=[]; if(!L.length) return "";
        let gs; [now,gs]=few?["none",[]]:pickFor(all); const w=W()[now], at=new Map(L.map((y,i)=>[y,i]));
        if(now==="none") return list(L,card,{key:"*",title:"",vis:L,items:L,on:true});
        gs=gs.map(g=>({...g,vis:g.items.filter(y=>at.has(y)).sort((a,b)=>at.get(a)-at.get(b))})).filter(g=>g.vis.length);
        if(w[3]==="seen") gs.sort((a,b)=>at.get(a.vis[0])-at.get(b.vis[0])); gs.sort((a,b)=>!a.key-!b.key);
        /* what is alone stays as it is if that is little; more of it shares a line */
        const min=F.o.min??1, noun=F.o.noun||"things", solo=g=>g.vis.length<min||gs.length>12&&g.vis.length===1&&!F.o.each, S=gs.filter(solo), n=S.reduce((k,g)=>k+g.vis.length,0);
        if(n>many()) gs=[...gs.filter(g=>!solo(g)),{key:"~rest",title:S.length===gs.length?noun.replace(/^./,c=>c.toUpperCase()):"Others",vis:S.flatMap(g=>g.vis).sort((a,b)=>at.get(a)-at.get(b)),items:S.flatMap(g=>g.items)}];
        gs.forEach(g=>{if(!g.title) g.title=gs.length>1?"Others":noun.replace(/^./,c=>c.toUpperCase())});
        groups=gs.filter(g=>g.vis.length>=min);
        const T=Date.now(), fresh=L.filter(y=>y&&T-(+y.added||+y.created||0)<15e3);      /* what was just added is not hidden */
        gs.forEach(g=>{g.id=(q?"?":"")+now+"|"+g.key; if(fresh.length===1&&open[g.id]==null&&g.vis.includes(fresh[0])) open[g.id]=1; g.on=open[g.id]!=null?!!open[g.id]:!!q&&L.length<=12});
        const out=gs.map(g=>g.vis.length<min?g.vis.map(card).join(""):`<section class="fd${g.on?" on":""}${F.just===g.key?" in":""}" data-gs="${e(g.key)}">${head(g)}${g.on?`<div class="fdb${F.o.raw?" rows":""}">${list(g.vis,card,g)}</div>`:""}</section>`).join("");
        return F.o.raw?out:`<div class="fds">${out}</div>`;
      },
      bar(add){
        const g=groups, some=g.length>1, k=` data-fk="${e(key)}"`; if(!g.length&&now!=="none"&&!add||!g.length&&!F.by&&!add) return "";
        return `<div class="gby">${F.o.fixed?"<span></span>":`<button type="button" data-gby${k} aria-haspopup="dialog"><span>Grouped by</span> <b>${e(W()[now||"none"][0])}</b><i class="i i-chev"></i></button>`}<span>${add||""}${some?`<button type="button" data-gall${k}>${g.some(x=>x.on)?"Fold all":"Open all"}</button>`:""}</span></div>`;
      },
      find:k=>groups.find(g=>g.key===k),
      toggle(k,to){const g=F.find(k); if(!g) return; open[g.id]=(to??!g.on)?1:0; put()},
      all(to){const on=to??!groups.some(g=>g.on); groups.forEach(g=>{open[g.id]=on?1:0}); put(); F.o.render()},
      /* opens the group a thing is in, so that it can be shown */
      show(x){const g=groups.find(y=>y.vis.includes(x)); if(!g) return; const far=g.vis.indexOf(x)>=(F.o.cap??30), id=now+"|"+g.key; if(g.on&&(!far||more.has(id))) return; if(far) more.add(id); F.toggle(g.key,true); F.o.render()},
      more(k){more.add(now+"|"+k); F.o.render()},
      ways(){return Object.entries(W()).map(([k,w])=>({id:k,on:k===now,word:w[0],sub:w[1]}))},
      pick(k,level){F.by=k; if(level!=null) F.level=Math.max(-3,Math.min(4,level)); F.save(); F.o.render()}};
    ALL.set(key,F); return F;
  }
  const holder=el=>{for(let p=el.parentElement;p&&p!==document.body;p=p.parentElement){const s=getComputedStyle(p).overflowY; if((s==="auto"||s==="scroll")&&p.scrollHeight>p.clientHeight) return p} return document.scrollingElement||document.documentElement};
  /* folds or unfolds, with the heading staying where it is on the screen, or coming into view if it was above it */
  function turn(F,k,to,from){
    const sel=`.ghd[data-fk="${window.CSS.escape(F.key)}"][data-g="${window.CSS.escape(k)}"]`, seen=()=>[...document.querySelectorAll(sel)].find(h=>h.getClientRects().length), was=seen(), top=was?was.getBoundingClientRect().top:0;
    F.toggle(k,to); F.just=k; F.o.render(); F.just="";
    Promise.resolve().then(()=>{const h=seen(); if(!h||!was) return; const y=h.getBoundingClientRect().top, s=holder(h), d=top<70?y-110:y-top; if(Math.abs(d)>1) s.scrollTop+=d; if(from) h.focus({preventScroll:true})});
  }
  if(typeof document!=="undefined") document.addEventListener("click",ev=>{
    const b=ev.target.closest&&ev.target.closest("[data-fk]"), F=b&&ALL.get(b.dataset.fk); if(!F||ev.defaultPrevented) return; const k=b.dataset.g;
    if(b.classList.contains("ghd")) turn(F,k,undefined,true); else if("gend" in b.dataset) turn(F,k,false,true); else if("gmore" in b.dataset) F.more(k); else if("gall" in b.dataset) F.all(); else if("gby" in b.dataset&&api.ask) api.ask(F);
  });
  /* shows the thing with this id: opens the groups it is in, and brings it into view */
  function reveal(id){
    for(const F of ALL.values()){const x=F.groups.flatMap(g=>g.vis).find(y=>y&&y.id===id); if(x) F.show(x)}
    const k=window.CSS.escape(id), el=[...document.querySelectorAll(`[data-id="${k}"],[data-run="${k}"]`)].find(x=>x.getClientRects().length); if(el) el.scrollIntoView({block:"center"}); return !!el;
  }
  const api={similar,by,on,when,doneLast,fold,words,turn,reveal,get:k=>ALL.get(k)}; return api;
})();
