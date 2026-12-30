"""Putting two sets of changes together (src/lib/merge.js), without a page around it.

  python tests/test_merge.py
"""
import json, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
JS = r"""
const fs=require("fs"); const store={}; global.window=global; global.document={documentElement:{getAttribute:()=>"log"}};
global.localStorage={getItem:k=>k in store?store[k]:null,setItem:(k,v)=>{store[k]=String(v)}}; global.parent=global;
(0,eval)(fs.readFileSync(process.argv[2],"utf8")); const D=SuiteData; let bad=0;
const J=JSON.stringify, ok=(n,c,x)=>{console.log((c?"ok   ":"FAIL ")+n+(c?"":"  "+J(x)));if(!c)bad++};
const m=(b,a,c,o)=>D.merge(b,a,c,o), I=(...x)=>x.map(([id,t,u])=>({id,t,updated:u||1}));
let b={items:I(["a","A"],["b","B"],["c","C"])}, log=[];
let r=m(b,{items:I(["a","A"],["b","B2",5],["c","C"],["d","D"])},{items:I(["a","A"],["c","C3",6],["e","E"])});
ok("changes, additions and a deletion from both sides",r.items.map(x=>x.id+x.t).join()==="aA,bB2,cC3,dD,eE"||r.items.map(x=>x.id+x.t).sort().join()==="aA,bB2,cC3,dD,eE",r);
r=m(b,{items:I(["a","A"],["b","B"],["c","C"])},{items:I(["a","A"],["c","C"])}); ok("deleted there",r.items.length===2,r);
r=m(b,{items:I(["a","A"],["c","C"])},b); ok("deleted here",r.items.length===2,r);
r=m(b,{items:I(["a","A"],["c","C"])},{items:I(["a","A"],["b","B9",9],["c","C"])}); ok("deleted here but changed there stays",r.items.length===3&&r.items.find(x=>x.id==="b").t==="B9",r);
r=m({items:[{id:"a",t:"x",n:"y",updated:1}]},{items:[{id:"a",t:"x1",n:"y",updated:5}]},{items:[{id:"a",t:"x",n:"y1",updated:9}]}); ok("two fields of one item",J(r.items[0])===J({id:"a",t:"x1",n:"y1",updated:9}),r);
r=m({items:[{id:"a",title:"Gel",t:"x",updated:1}]},{items:[{id:"a",title:"Gel",t:"mine",updated:5}]},{items:[{id:"a",title:"Gel",t:"theirs",updated:9}]},{key:"k",log}); ok("one field changed twice: the later one, and it is written down",r.items[0].t==="theirs"&&log.length===1&&log[0].lost==="mine"&&log[0].field==="t"&&log[0].title==="Gel",[r,log]);
D.put(r,log[0].path,log[0].lost); ok("the other version after all",r.items[0].t==="mine",r);
log=[]; r=m({items:[{id:"a",t:"x",updated:1}]},{items:[{id:"a",t:"mine",updated:9}]},{items:[{id:"a",t:"theirs",updated:5}]},{log}); ok("later here",r.items[0].t==="mine",r);
const T="First line of the note.\nSecond line.\nThird line."; r=m({t:T},{t:T.replace("Second","2nd")},{t:T+"\nFourth."}); ok("a text changed in two places",r.t==="First line of the note.\n2nd line.\nThird line.\nFourth.",r);
r=m({t:T},{t:T+"\nfrom here"},{t:T+"\nfrom there"}); ok("a text continued on both",r.t===T+"\nfrom here\nfrom there",r);
r=m({tags:["a","b"]},{tags:["a","b","c"]},{tags:["b","d"]}); ok("tags",r.tags.slice().sort().join()==="b,c,d",r);
r=m({steps:I([1,"a"],[2,"b"],[3,"c"])},{steps:I([3,"c"],[1,"a"],[2,"b"])},{steps:I([1,"a"],[2,"b"],[3,"c"],[4,"d"])}); ok("a new order here, a new step there",r.steps.map(x=>x.id).join()==="3,4,1,2"||r.steps.map(x=>x.id).join()==="3,1,2,4",r);
r=m(b,{items:I(["n","N"],["a","A"],["b","B"],["c","C"])},{items:I(["a","A"],["b","B"],["c","C"],["z","Z"])}); ok("new ones keep their place",r.items.map(x=>x.id).join()==="n,a,b,c,z",r);
r=m({rows:[[1,2],[3,4]],fit:{p:[1]}},{rows:[[1,2],[3,5]],fit:{p:[2]}},{rows:[[1,2],[3,4]],fit:{p:[1]},notes:"n"}); ok("numbers of an assay stay together",J(r.rows)==="[[1,2],[3,5]]"&&r.fit.p[0]===2&&r.notes==="n",r);
r=m({projects:{a:{name:"A"}}},{projects:{a:{name:"A"},b:{name:"B"}}},{projects:{a:{name:"A1"}}}); ok("projects",r.projects.a.name==="A1"&&r.projects.b.name==="B",r);
r=m({ties:[{n:"jobs|1",p:"x"}]},{ties:[{n:"jobs|1",p:"x"},{n:"jobs|1",p:"y"}]},{ties:[{n:"jobs|1",p:"x"},{n:"jobs|2",p:"x"}]}); ok("ties, which have no id",r.ties.length===3,r);
/* the first time: nothing is known of before */
r=m(undefined,{items:I(["a","A"],["b","new",9])},{items:I(["b","old",2],["c","C"])},{prefer:"theirs"}); ok("first time: everything of both",r.items.length===3&&r.items.find(x=>x.id==="b").t==="new",r);
let rm={}; r=m(undefined,{jobs:[{id:"z1",jobid:"77",cluster:"Big One",name:"md",status:"queued",updated:1}],allocs:[]},{jobs:[{id:"a1",jobid:"77",cluster:"bigone",name:"md",status:"running",updated:2}],allocs:[]},{key:"hpctracker.v1",remap:rm}); ok("the same job typed on both is one",r.jobs.length===1&&r.jobs[0].status==="running"&&r.jobs[0].id==="a1"&&rm.z1==="a1",[r,rm]);
r=m({atoms:[{id:1,x:0}],bonds:[]},{atoms:[{id:1,x:5}],bonds:[]},{atoms:[],bonds:[{id:9}]},{key:"mech.scheme_q",log:[]}); ok("a drawing is never mixed",J(r)===J({atoms:[{id:1,x:5}],bonds:[]}),r);
/* an app that holds its data while something else writes */
store.k=J(b); const app=D.load("k"); const other=JSON.parse(store.k); other.items.push({id:"from-elsewhere"}); store.k=J(other); app.items.push({id:"from-the-app"}); app.items.shift(); D.save("k",app); let s=JSON.parse(store.k).items.map(x=>x.id); ok("saving over a newer copy keeps both",s.includes("from-elsewhere")&&s.includes("from-the-app")&&!s.includes("a"),s);
app.items.push({id:"again"}); D.save("k",app); s=JSON.parse(store.k).items.map(x=>x.id); ok("and the next time too",s.includes("from-elsewhere")&&s.includes("again")&&!s.includes("a"),s);
/* random: the same result whoever starts, no item lost that nobody deleted, none back that one deleted and nobody touched */
let seed=7; const rnd=n=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed%n}; let wrong=0;
for(let q=0;q<4000;q++){
  const B=[...Array(rnd(8))].map((_,i)=>({id:"i"+i,t:rnd(3),u:"x",updated:1})), edit=(L,w)=>{L=L.map(x=>({...x}));for(let e=rnd(4);e--;){const k=rnd(3);if(k===0)L.splice(rnd(L.length+1),0,{id:w+q+"_"+e,t:1,updated:2});else if(L.length&&k===1)L.splice(rnd(L.length),1);else if(L.length){const x=L[rnd(L.length)];x[rnd(2)?"t":"u"]=w+rnd(9);x.updated=2+rnd(9)}}return L};
  const x=edit(B,"m"),y=edit(B,"t"),z=m(B,x,y),z2=m(B,y,x),ids=L=>new Set(L.map(i=>i.id)),Z=ids(z),X=ids(x),Y=ids(y),BB=ids(B);
  if(J([...Z].sort())!==J([...ids(z2)].sort())) wrong++; for(const i of X) if(!BB.has(i)&&!Z.has(i)) wrong++; for(const i of Y) if(!BB.has(i)&&!Z.has(i)) wrong++;
  for(const i of B) if((!X.has(i.id)||!Y.has(i.id))&&Z.has(i.id)){const left=x.find(k=>k.id===i.id)||y.find(k=>k.id===i.id);if(!left||J(left)===J(i)) wrong++}
  if(new Set(z.map(i=>i.id)).size!==z.length) wrong++; if(!D.same(m(z,z,z),z)||!D.same(m(B,B,y),y)||!D.same(m(B,x,B),x)) wrong++;
}
ok("4000 random pairs",wrong===0,wrong); process.exit(bad?1:0);
"""
p = subprocess.run(["node", "-", str(ROOT / "src/lib/merge.js")], input=JS, text=True)
sys.exit(p.returncode)
