/* pipes.js: what a computational pipeline is, for Pipelines, Main and the work folders (put in by build.py). No page, no storage.

   pipelines.v1 = {pipelines: [{id, title, kind, proj, desc, env, inputs, stages: [{id, text, prog, time (hours), cmd}], tags, star, v, history, created, updated}],
                   runs: [{id, pid, title (of the pipeline), name (the system it is for), v, proj, dir, env, inputs, vars: {name: value}, stages (a copy),
                           st: {stage id: {s: "run"|"done"|"failed"|"skip", from, at, job (id in the HPC tracker), note}}, notes, started, ended, outcome, updated}], lastProj}

   A stage that is tied to a calculation of the tracker follows it, until somebody says otherwise here: whichever changed last counts. */
const Pipes=(()=>{
  const KINDS=[{id:"md",name:"Classical MD",c:"--sky"},{id:"qmmm",name:"QM/MM",c:"--violet"},{id:"qm",name:"QM and DFT",c:"--pink"},{id:"sampling",name:"Enhanced sampling",c:"--teal"},
    {id:"dock",name:"Docking and screening",c:"--gold"},{id:"setup",name:"Modelling and setup",c:"--green"},{id:"analysis",name:"Analysis",c:"--blue"},{id:"other",name:"Other",c:"--muted"}];
  const STATES={todo:["To do","--edge"],queue:["Queued","--gold"],run:["Running","--accent"],done:["Done","--green"],failed:["Failed","--danger"],skip:["Skipped","--muted"]};
  const OUT={ok:["Worked","--green"],partial:["Partly","--gold"],failed:["Failed","--danger"]};
  const JOB={queued:"queue",running:"run",done:"done",analysed:"done",failed:"failed",cancelled:"failed"};
  const A=v=>Array.isArray(v)?v:[], O=v=>v&&typeof v==="object"&&!Array.isArray(v)?v:{}, T=v=>v==null?"":typeof v==="string"?v:String(v), ok=x=>!!x&&typeof x==="object"&&!Array.isArray(x);
  const kind=id=>KINDS.find(k=>k.id===id)||KINDS[KINDS.length-1];

  /* ---- anything stored, imported or damaged, as the shape above */
  const stages=L=>A(L).filter(ok).map((s,i)=>({...s,id:T(s.id)||"s"+(i+1),text:T(s.text),prog:T(s.prog),time:+s.time>0?+s.time:0,cmd:T(s.cmd)}));
  const pipe=p=>({...p,id:T(p.id),title:T(p.title)||"Untitled pipeline",kind:kind(p.kind).id,proj:T(p.proj),desc:T(p.desc),env:T(p.env),inputs:T(p.inputs),stages:stages(p.stages),tags:A(p.tags).map(T),v:+p.v||1,history:A(p.history),star:!!p.star});
  const run=r=>{const st={}; for(const [k,x] of Object.entries(O(r.st))) if(ok(x)) st[k]=x; const vars={}; for(const [k,x] of Object.entries(O(r.vars))) vars[k]=T(x);
    return {...r,id:T(r.id),pid:T(r.pid),title:T(r.title)||"Pipeline",name:T(r.name)||T(r.title)||"Run",proj:T(r.proj),dir:T(r.dir),env:T(r.env),inputs:T(r.inputs),notes:T(r.notes),vars,stages:stages(r.stages),st,started:+r.started||+r.created||0,ended:+r.ended||null}};

  /* ---- time: hours, as people write them for a queue */
  function hours(s){
    s=T(s).trim().toLowerCase(); if(!s) return 0;
    let m=/^(?:(\d+)-)?(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(s); if(m) return (+m[1]||0)*24+ +m[2]+m[3]/60+(+m[4]||0)/3600;
    if(/^\d+([.,]\d+)?$/.test(s)) return parseFloat(s.replace(",","."));
    let t=0, hit=false; const re=/(\d+(?:[.,]\d+)?)\s*(weeks?|w|days?|d|hours?|hrs?|h|minutes?|mins?|m)\b/g;
    while((m=re.exec(s))){hit=true; t+=parseFloat(m[1].replace(",","."))*({w:168,d:24,h:1,m:1/60})[m[2][0]]}
    return hit?t:0;
  }
  function label(h){
    h=+h||0; if(h<=0) return ""; if(h<1) return Math.max(1,Math.round(h*60))+" min"; const m=Math.round(h*60);
    if(h<=96) return m%60?`${Math.floor(m/60)} h ${m%60} min`:`${m/60} h`;
    const d=Math.floor(m/1440), r=Math.round(m%1440/60); return `${d} d${r?` ${r} h`:""}`;
  }
  const total=p=>A(p.stages).reduce((a,s)=>a+(+s.time||0),0);
  /* a stage by its first words: up to the first comma, colon or full stop */
  const short=(s,n)=>{const t=T(s&&s.text).split("\n")[0].trim().split(/[:;,(]|\.\s/)[0].trim()||T(s&&s.prog)||"Stage"; n=n||34; return t.length>n?t.slice(0,n-1).trim()+"…":t};

  /* ---- {system}, {dir} and other names in the commands, as in the Command vault. ${HOME} is the shell's own */
  const VAR=/(\$?)\{([A-Za-z_][\w-]{0,30})\}/g;
  const vars=p=>{const out=[]; for(const t of [T(p.env),T(p.inputs),...A(p.stages).map(s=>T(s.cmd))]) for(const m of t.matchAll(VAR)) if(!m[1]&&!out.includes(m[2])) out.push(m[2]); return out};
  const OWN=["system","dir"], asks=p=>vars(p).filter(v=>!OWN.includes(v));
  const fill=(t,r)=>T(t).replace(VAR,(all,d,v)=>{if(d) return all; const x=v==="system"?r.name:v==="dir"?r.dir:O(r.vars)[v]; return x?x:all});

  /* ---- where a run is */
  function state(r,s,jobs){
    const x=O(O(r.st)[s.id]), j=x.job&&jobs?jobs.get(x.job):null, own=x.s&&STATES[x.s]?x.s:"todo";
    if(j&&(+j.updated||0)>=(+x.at||0)){const w=JOB[j.status]; if(w) return {s:w,job:j,note:T(x.note),from:+j.start||+j.submitted||+x.from||0,at:w==="done"||w==="failed"?+j.end||+j.updated||0:+x.at||0}}
    return {s:own,job:j,note:T(x.note),from:+x.from||0,at:+x.at||0};
  }
  /* the whole run: a state for each stage, how many are behind it, the one that matters now, and a word for all of it */
  function look(r,jobs){
    const S=A(r.stages), L=S.map(s=>state(r,s,jobs)), over=x=>x.s==="done"||x.s==="skip", n=S.length, done=L.filter(over).length;
    let i=L.findIndex(x=>x.s==="failed"); if(i<0) i=L.findIndex(x=>x.s==="run"); if(i<0) i=L.findIndex(x=>x.s==="queue"); if(i<0) i=L.findIndex(x=>!over(x));
    const now=i<0?null:L[i].s, w=r.ended?"ended":n&&done===n?"ready":now==="todo"||!now?(done?"wait":"new"):now;
    return {L,n,done,i,now:i<0?null:S[i],at:i<0?null:L[i],w};
  }
  const WORD={new:["Not started","--muted"],wait:["Next stage","--gold"],queue:["Queued","--gold"],run:["Running","--accent"],failed:["Failed","--danger"],ready:["All done","--green"]};
  const word=(r,k)=>r.ended?OUT[r.outcome]||["Finished","--muted"]:WORD[k.w];

  /* ---- programs, by what a command starts with or a text mentions */
  const PROGS=[["GROMACS",/^gmx(_mpi|_d)?\b|\bgromacs\b/i],["CP2K",/^cp2k|\bcp2k\b/i],["Gaussian",/^g(09|16)\b|\bgaussian\b/i],["ORCA",/^orca\b|\borca\b/i],["AMBER",/^(pmemd|sander)|\bamber\b/i],["AmberTools",/^(tleap|antechamber|parmchk2?|cpptraj|pdb4amber|MMPBSA\.py)\b|\bambertools\b/i],
    ["PLUMED",/^plumed\b|\bplumed\b/i],["NAMD",/^namd[23]?\b|\bnamd\b/i],["LAMMPS",/^(lmp|lammps)|\blammps\b/i],["OpenMM",/\bopenmm\b/i],["xtb",/^xtb\b|\bxtb\b/i],["CREST",/^crest\b|\bcrest\b/i],["VASP",/^vasp|\bvasp\b/i],["AutoDock Vina",/^vina\b|\bvina\b/i],["GNINA",/^gnina\b|\bgnina\b/i],
    ["ColabFold",/^colabfold|\bcolabfold\b/i],["AlphaFold",/\balphafold\b/i],["Boltz",/^boltz\b|\bboltz\b/i],["Rosetta",/\brosetta/i],["RFdiffusion",/\brfdiffusion\b/i],["ACPYPE",/^acpype\b|\bacpype\b/i],["PDB2PQR",/^pdb2pqr|\bpdb2pqr\b/i],["PROPKA",/^propka|\bpropka\b/i],["Open Babel",/^obabel\b|\bopen babel\b/i],["gmx_MMPBSA",/^gmx_MMPBSA\b/i],["Packmol",/^packmol\b|\bpackmol\b/i],["MDAnalysis",/\bmdanalysis\b/i],["VMD",/^vmd\b/i],["Python",/^python3?\b|\bpython script\b/i]];
  const LAUNCH=/^(?:(?:srun|mpirun|mpiexec(?:\.\w+)?|nohup|time|exec|env)\b(?:\s+-{1,2}[\w-]+(?:[= ](?!-)[\w.:/${}]+)?)*\s+)+/;
  const progOf=line=>{const c=T(line).trim().replace(LAUNCH,"").replace(/^(?:[\w./${}~-]*\/)(?=[\w.-]+(\s|$))/,""), p=PROGS.find(x=>x[1].test(c)); return p?p[0]:""};

  /* ---- stages from text. A list: one per line, "Production MD, GROMACS, 24 h". A script: its comments say what a stage does, and what
     follows them are its commands; modules and environments go to env */
  const CMD=/^(?:\$ |gmx|srun|mpirun|mpiexec|sbatch|cp2k|g16|g09|orca |pmemd|sander|tleap|antechamber|parmchk|cpptraj|plumed |namd|lmp|xtb |crest |vina|gnina|colabfold|boltz |acpype|pdb2pqr|propka|obabel|packmol|python3? |bash |sh |\.\/|cd |cp |mv |mkdir |echo |export |awk |sed |grep |for |while |if |cat |rm |ln |tar |MMPBSA|gmx_MMPBSA|conda |module |source |[A-Za-z_]\w*=)/;
  const ENV=/^(?:module (?:load|purge|use|swap|add)|ml |source |conda activate|mamba activate|micromamba activate|export |spack load)/;
  function fromText(text,uid){
    const id=uid||(()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7)), lines=T(text).replace(/\r\n?/g,"\n").split("\n"), some=lines.filter(l=>l.trim()), out=[], env=[], add=(t,cmd)=>{const s={id:id(),text:t,prog:"",time:0,cmd:cmd||""}; out.push(s); return s};
    if(/^#!/.test(T(text).trim())||some.length>1&&some.filter(l=>CMD.test(l.trim())).length>=some.length*.3&&some.some(l=>CMD.test(l.trim()))){
      let cur=null, note=[], hold="", inside=0;
      for(const raw of lines){
        const l=raw.replace(/^\$ /,"").replace(/\s+$/,""), t=l.trim(); if(!t){if(hold===""&&!inside&&cur&&cur.cmd) cur.open=false; continue}
        if(!inside&&hold===""&&/^#/.test(t)){if(/^#!|^#SBATCH|^#PBS|^#\$|^#?[-=#\s*]+$/.test(t)) continue; const c=t.replace(/^#+\s*/,"").replace(/[-=#*\s]+$/,"").trim(); if(c) note.push(c); continue}
        if(!inside&&hold===""&&!note.length&&!out.length&&/^(set -|ulimit|shopt|cd "?\$\{?SLURM)/.test(t)) continue;
        if(!inside&&hold===""&&ENV.test(t)){env.push(t); continue}
        if(note.length||!cur||cur.open===false&&!inside&&hold===""){cur=add(note.join(" ").replace(/^(?:step|stage)?\s*\d+\s*[.):-]\s*/i,"")); note=[]}
        cur.cmd+=(cur.cmd?"\n":"")+l; hold=/\\$/.test(t)?"\\":"";
        inside=Math.max(0,inside+(/^(for|while|until|if|case)\b/.test(t)&&!/;\s*(done|fi)\s*$/.test(t)?1:0)-(/^(done|fi|esac)\b/.test(t)?1:0));
      }
      out.forEach(s=>{delete s.open; const first=s.cmd.split("\n").find(l=>progOf(l))||s.cmd.split("\n")[0]; s.prog=progOf(first); if(!s.text) s.text=first.trim().replace(LAUNCH,"").split(/\s+/).slice(0,2).join(" "); s.time=/\bpython\b/i.test(s.prog)?0:hours((/\b(\d+(?:[.,]\d+)?\s*(?:h|hours?|days?|d|min))\b/i.exec(s.text)||[])[1]||"")});
      return {stages:out.filter(s=>s.cmd||s.text),env:env.join("\n")};
    }
    for(const raw of some){
      const l=raw.trim().replace(/^\s*(?:(?:step|stage)\s*\d+\s*[.):-]?\s*|\(?\d+[.)\]:]\s+|[-•*]\s+)/i,"").trim(); if(!l||/^#+\s/.test(l)&&out.length===0&&some.length>1) continue;
      const s=add(""), rest=[]; for(const part of l.split(/\s*[|;]\s*|,\s+/)){const h=/^~?\s*\d+(?:[.,]\d+)?\s*(?:weeks?|w|days?|d|hours?|hrs?|h|minutes?|mins?|min)$|^(?:\d+-)?\d+:\d{2}(?::\d{2})?$/i.test(part)?hours(part.replace("~","")):0, p=PROGS.find(x=>x[0].toLowerCase()===part.toLowerCase()); if(h&&!s.time&&rest.length) s.time=h; else if(p&&!s.prog&&rest.length) s.prog=p[0]; else rest.push(part)}
      s.text=rest.length>1?l.slice(0,l.indexOf(rest[rest.length-1])+rest[rest.length-1].length):rest[0]||l; if(!s.prog){const p=PROGS.find(x=>x[1].test(s.text)&&x[0]!=="Python"); if(p) s.prog=p[0]}
    }
    return {stages:out,env:""};
  }

  /* ---- a pipeline to read, and one to run: every {name} becomes a variable at the top */
  function md(p){
    const f=t=>["```bash",T(t).trim(),"```"], S=A(p.stages), b=total(p);
    return [`# ${T(p.title).replace(/\s+/g," ").trim()}`,"",`${kind(p.kind).name}, ${S.length} ${S.length===1?"stage":"stages"}${b?`, about ${label(b)}`:""}. Version ${p.v||1}.`,"",T(p.desc).trim(),"",...(T(p.env).trim()?["## Environment","",...f(p.env),""]:[]),...(T(p.inputs).trim()?["## Inputs","",T(p.inputs).trim(),""]:[]),"## Stages","",
      ...S.flatMap((s,i)=>[`${i+1}. ${T(s.text).replace(/\s*\n+\s*/g," ").trim()||short(s)}${s.prog||s.time?` (${[s.prog,label(s.time)].filter(Boolean).join(", ")})`:""}`,...(T(s.cmd).trim()?["",...f(s.cmd).map(l=>"   "+l),""]:[])])].join("\n").replace(/\n{3,}/g,"\n\n").trim()+"\n";
  }
  function sh(p){
    const V=vars(p), n=v=>v.replace(/-/g,"_"), use=t=>T(t).replace(VAR,(a,d,v)=>d?a:"${"+n(v)+"}").trim(), note=t=>T(t).split("\n").map(l=>"# "+l.trim()).join("\n");
    return ["#!/bin/bash",note(`${p.title} (version ${p.v||1})`),...(T(p.desc).trim()?[note(p.desc)]:[]),"set -euo pipefail","",...(V.length?["# what changes from one run to the next",...V.map(v=>v==="system"?'system="${1:?give the name of the system}"':v==="dir"?'dir="${2:-$PWD}"':`${n(v)}=""          # fill in`),""]:[]),...(T(p.env).trim()?["# environment",use(p.env),""]:[]),...(T(p.inputs).trim()?[note("inputs: "+use(p.inputs)),""]:[]),
      ...A(p.stages).flatMap((s,i)=>[note(`${i+1}. ${T(s.text).trim()||short(s)}${s.prog||s.time?` (${[s.prog,label(s.time)].filter(Boolean).join(", ")})`:""}`),use(s.cmd)||"# (no command written down)",""])].join("\n").trim()+"\n";
  }
  return {KINDS,STATES,OUT,WORD,PROGS:PROGS.map(p=>p[0]),kind,pipe,run,hours,label,total,short,vars,asks,fill,state,look,word,progOf,fromText,md,sh};
})();
