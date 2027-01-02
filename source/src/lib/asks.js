/* asks.js: what does this email or chat ask somebody to do? Asks.find(text, {today, dates, subject}) gives
     {list: [{text, due, said}], who, mail}      what there is to do, by when, and the sentence that says so; who wrote, if it is signed
   Rules for English, Portuguese and Spanish, all on the device. It misses some and now and then takes one too many, so whoever
   imports sees the list and ticks what is right. dates(text, today) is ImportKit's: it finds dates that are written out; the ones
   a person says ("by Friday", "amanhã", "fim do mês") are found here. */
const Asks=(()=>{
  const set=s=>new Set(s.split(/\s+/).filter(Boolean)), L="\\p{L}";
  /* what an office and a lab ask for. In SOFT are words that are names of things as often ("test results"): at a place where only the
     word itself tells, they need "the", "me" or the like behind them */
  const SOFT=set("test report plot run copy show set start stop change order present help mark look book draft review answer request return share close print fix sign back file figure note study time question comment update upload download check list call email mail text");
  const BENCH=set("add remove insert weigh wash store turn keep put take collect switch move mix run measure prepare label load transfer clean repeat purify");      /* the steps of a protocol start with these too */
  const HARD=set(`send forward give tell ask write reply respond inform notify remind contact phone ring invite meet discuss talk speak explain describe suggest propose confirm verify validate approve decide choose select pick submit resubmit deposit publish attach include add insert remove delete replace correct revise rewrite proofread edit read finish complete prepare make create build produce generate compile collect gather bring take fetch get find search organize organise arrange schedule reschedule plan cancel postpone register enrol enroll apply attend join come go visit buy purchase pay renew fill install configure try rerun repeat redo recalculate calculate compute measure weigh analyse analyze compare simulate simulate optimize optimise express purify clone synthesize synthesise characterize characterise cite summarize summarise translate format convert rename move save store keep put use provide supply deliver hand grade evaluate assess teach supervise follow finalize finalise merge commit push deploy clean wash switch turn leave let ensure consider think clarify resend recheck double-check`);
  const verb=w=>{w=w.toLowerCase();return HARD.has(w)||SOFT.has(w)};
  const OBJ="(?:the|a|an|my|your|our|their|his|her|its|this|that|these|those|all|both|any|some|me|him|us|them|it|whether|if|what|when|where|how|who|which|out|up|back|to|for|with|on|in|about|at|\\p{Lu}[\\p{L}.]+)\\b";
  /* a phrase that starts with something to do */
  const does=s=>{const m=/^([a-z]+(?:-[a-z]+)?)\b\s*(.*)$/i.exec(s); return !!m&&(HARD.has(m[1].toLowerCase())||(SOFT.has(m[1].toLowerCase())&&new RegExp("^"+OBJ,"u").test(m[2])))};
  const INF=`${L}{2,}(?:ar|er|ir|or|ôr)(?:-${L}+)*(?:me|nos|le|les|lo|la|los|las|melo|melos|noslo)?(?!${L})`;
  const POL="(?:,? ?(?:please|pls|kindly|also|maybe|perhaps|possibly|quickly|just|still|then|both|all|guys|por favor|pf|sff|também|tb|ainda|só|já|también|todavía),?)*";
  const R=(s,f)=>new RegExp(s,(f||"i")+"u");
  /* [pattern, test of what follows]; the last group is what is asked */
  const ASK=[
    [R(`\\b(?:could|can|would|will) (?:you|u)${POL} (?!(?:like|be|believe|say|imagine|see|guess|have (?:time|any)|mind)\\b)(.+)`)],
    [R(`\\bwould you mind (${L}+ing\\b.*)`),null,"ing"],
    [R(`\\b(?:please|pls|kindly),? (?:also |do |then |just )*(.+)`),s=>verb(s.split(/[\s,]/)[0])&&!/^(?:find|note|see|contact (?:me|us) if|let (?:me|us) know if (?:you (?:have|need)|there (?:is|are)|any)|do not|don)\b/i.test(s)],
    [R(`\\b(?:don['’]?t|do not) forget (?:to |about )(.+)`)], [R(`\\bremember to (.+)`)], [R(`\\b(?:make|be) sure (?:to |that (?:you |we )?|you )(.+)`)],
    [R(`\\b(?:you|we)(?:['’]ll| will)?(?: (?:also|still|just|really|all|both|then))* (?:need|have|ought|are supposed|['’]?ve got) to (.+)`),s=>does(s)],
    [R(`\\b(?:you|we)(?: (?:also|still|really))* (?:should|must)(?: (?:also|still|really|then))* (.+)`),s=>does(s)],
    [R(`\\bif you (?:could|would|can)${POL} (.+)`),s=>does(s)],
    [R(`\\b(?:i|we)(?:['’]d| would)? (?:need|want|like|ask) you to (.+)`),s=>does(s)], [R(`\\bare you able to (.+)`)],
    [R(`\\b(?:shall|could|can|should) we (.+)`),s=>does(s)], [R(`\\blet['’]?s (.+)`),s=>does(s)],
    [R(`\\b(?:podes|podias|pode|poderias?|podem|poderiam|consegues|consegue|conseguias)${POL} (${INF}.*)`)],
    [R(`\\b(?:temos|tens|tem|têm|precisamos|precisas|precisa|é preciso|é necessário|convém|falta|faltam|devemos|deves|deve|devias|era bom|seria bom)${POL}(?: (?:de|que|a))?${POL} (${INF}.*)`)],
    [R(`\\bn[ãa]o (?:te|se|nos|vos) esque\\p{L}+ (?:de|que) (.+)`)], [R(`\\blembra-te de (.+)`)], [R(`\\blembre-se de (.+)`)], [R(`\\b(?:reminder|reminding you) to (.+)`)],
    [R(`\\b(?:agradec(?:ia|íamos|emos|ería|eríamos)|agradeço|solicit(?:o|amos|a-se)|pedimos|peço|preciso|precisamos|gostava|gostaria|necesito|necesitamos|ruego|rogamos)(?:-lhes?|-vos|-te)? (?:te |os |le |les )?que (.+)`),null,"whole"],
    [R(`\\b(?:puedes|podrías|podrias|puede|podría|podéis|pueden)${POL} (${INF}.*)`)], [R(`\\b(?:hay|tenemos|tienes|tiene|tenéis) que (.+)`)],
    [R(`\\bno (?:te )?olvides? (?:de )?(.+)`)], [R(`\\b(?:recuerda|acuérdate de|recuerde) (${INF}.*)`)],
    [R(`\\b(?:por favor|pf|sff|se faz favor),? (.+)`),s=>/^\p{L}+(?:-\p{L}+)?(?:\s|$)/u.test(s)&&!/^(?:não hesite|no dude|veja em anexo|ver anexo)/i.test(s)]
  ];
  /* somebody's own note: "I need to ..." counts only where nobody has signed */
  const OWN=[R(`\\bi(?: (?:also|still|just|really))* (?:need|have|must|should) (?:to )?(.+)`),R(`\\b(?:tenho|preciso)${POL}(?: (?:de|que))? (${INF}.*)`),R(`\\btengo que (.+)`)];
  const MARK=/^(?:[-*•–]\s*)?(?:(?:to[- ]?do|action(?: item| point)?|task|tarefa|por fazer|pendiente)s?\s*[:–-]\s*|\[\s?\]\s*|☐\s*)(.+)/iu;
  const HEAD=/^(?:\W*)(?:to[- ]?dos?(?: list)?|action (?:items|points)|next steps|tasks|tarefas|próximos passos|a fazer|por fazer|pendientes|próximos pasos|tareas)\s*:?\s*$/iu;
  const BUL=/^(?:[-*•–]|\(?\d{1,2}[.)]|\(?[a-z]\))\s+(.+)/u;
  const DOPT=/^(?:envia|manda|confirma|responde|diz|verifica|liga|marca|prepara|revê|assina|preenche|submete|faz|traz|pede|pergunta|avisa|partilha|envíame|mándame|manda|confirma|revisa|llama|avisa|prepara|dime)(?:-(?:me|nos|lhe|lhes))?(?!\p{L})\s*\p{L}/iu;

  /* ---------------- dates as people say them ---------------- */
  const DAYS=[["sunday","domingo"],["monday","segunda","lunes"],["tuesday","terça","martes"],["wednesday","quarta","miércoles","miercoles"],["thursday","quinta","jueves"],["friday","sexta","viernes"],["saturday","sábado","sabado"]], dayNo=w=>DAYS.findIndex(d=>d.includes(w.toLowerCase()));
  const PTFEIRA="(?:segunda|terça|quarta|quinta|sexta)(?:[- ]feira|(?=\\s*(?:[,.;:!?)]|$|de manhã|à tarde|à noite|que vem|às)))", WD=`(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday|domingo|sábado|sabado|lunes|martes|miércoles|miercoles|jueves|viernes|${PTFEIRA})`;
  const at=(today,n)=>{const d=new Date(today+"T12:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
  function said(s,today){
    const now=new Date(today+"T12:00Z").getUTCDay(), fri=(5-now+7)%7, out=[], add=(re,f)=>{const m=R(re).exec(s); if(m) out.push({at:m.index,len:m[0].length,date:at(today,f(m))})}, B=`(?<!${L})`, E=`(?!${L})`;
    add(`${B}(?:the )?day after tomorrow${E}|${B}depois de amanhã${E}|${B}pasado mañana${E}`,()=>2);
    add(`${B}(?:tomorrow|tmrw|amanhã)${E}|(?<!la )(?<!pasado )${B}mañana${E}`,()=>1);
    add(`${B}(?:(?:by |until |before )?(?:the )?end of (?:the |to)?day|eod|today|tonight|this (?:morning|afternoon|evening)|hoje|hoy|esta (?:tarde|noite|noche|manhã))${E}`,()=>0);
    add(`${B}(?:(next|próxima|próximo) )?(${WD})( que vem| que viene)?`,m=>{const n=dayNo(m[2].replace(/[- ]feira$/i,"")); let d=(n-now+7)%7||7; if(m[1]&&/^next$/i.test(m[1])&&n){const mon=(1-now+7)%7||7; d=mon+(n-1)} return d});
    add(`${B}(?:(?:the )?end of (?:the |this )?week|eow|this week|(?:o )?(?:fim|final) da semana|esta semana|(?:el )?final de la semana)${E}`,()=>now===6||now===0?fri:fri);
    add(`${B}(?:next week|(?:a |na )?(?:próxima semana|semana que vem)|(?:la )?(?:próxima semana|semana que viene))${E}`,()=>((1-now+7)%7||7)+4);
    add(`${B}(?:(?:the )?end of (?:the |this )?month|(?:o )?(?:fim|final) do mês|(?:el )?(?:fin|final) de(?:l)? mes|finales de mes)${E}`,()=>{const d=new Date(today+"T12:00Z"), e=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0,12)); return Math.round((e-d)/864e5)});
    add(`${B}(?:in|within|dentro de|en|daqui a) (\\d{1,2}|a|an|one|two|three|uma?|una?|dois|duas|dos|três|tres) (days?|weeks?|dias?|días?|semanas?)${E}`,m=>{const n={a:1,an:1,one:1,um:1,uma:1,un:1,una:1,two:2,dois:2,duas:2,dos:2,three:3,"três":3,tres:3}[m[1].toLowerCase()]??+m[1]; return n*(/^(?:w|s)/i.test(m[2])?7:1)});
    return out.sort((a,b)=>a.at-b.at||b.len-a.len)[0]||null;
  }
  /* the date of a phrase, and the phrase without it where it stands at the end or the beginning */
  const PREP="(?:(?:by|before|until|till|on|for|due(?: on| by)?|no later than|not later than|latest by|this coming|até(?: [àa]o?)?|antes d[eoa]|para(?: [oa])?|hasta(?: el)?|antes del?|para el|el|na|no|em|in|at|a|o)\\s+)*(?:the\\s+|the coming\\s+)?";
  function dated(s,ctx){
    const abs=ctx.dates(s,ctx.today).filter(d=>d.date>=ctx.today)[0], rel=said(s,ctx.today), d=abs&&(!rel||abs.at<=rel.at)?abs:rel; if(!d) return {text:s,due:""};
    const pre=s.slice(0,d.at), post=s.slice(d.at+d.len), m=R(`(?:^|[\\s,(]+)(?:(?:which|that) (?:is|are) )?${PREP}$`).exec(pre), cut=pre.slice(0,m?m.index:pre.length).trim(), tail=post.replace(/^\)?\s*(?:,? ?(?:at the latest|latest|o mais tardar|a más tardar|if (?:you can|possible)|se possível|se puderes|si puedes|at \d[\d:.h]*\s*(?:am|pm|h)?|às \d[\d:.h]*|(?:morning|afternoon|evening|noon)|de manhã|à tarde|please|por favor|ok|thanks|obrigad[oa]|gracias))*/iu,"").trim();
    if(/^[\s.,;:!?)]*$/.test(tail)&&/\s/.test(cut)) return {text:cut,due:d.date};
    if(!cut&&/\p{L}/u.test(tail)) return {text:tail.replace(/^[\s,.:;-]+/,""),due:d.date};
    return {text:s,due:d.date};
  }

  /* ---------------- who wrote, and what they wrote ---------------- */
  const BYE=/^\W*(?:best(?: regards| wishes)?|kind(?:est)? regards|warm(?:est)? regards|many thanks|regards|cheers|thanks(?: a lot| in advance| so much)?|thank you(?: very much| in advance| so much)?|sincerely|yours|all the best|talk soon|(?:com os )?(?:melhores )?cumprimentos|abraços?|um abraço|obrigad[oa]|beijinhos?|até (?:já|logo|breve)|(?:un )?(?:cordial )?saludos?|un abrazo|(?:muchas )?gracias)\b[^\p{L}]*$/iu;
  const HELLO=/^(?:hi|hello|hey|dear|good (?:morning|afternoon|evening)|olá|ola|caro|cara|caros|bom dia|boa (?:tarde|noite)|estimad[oa]s?|hola|buenos días|buenas(?: tardes)?)(?!\p{L})(?:[^.!?\n]{0,40}[,!:]|\s+\p{Lu}[\p{L}. ]{0,30}$)?\s*/iu;
  const NAME=/^\p{Lu}[\p{L}'’-]+(?:\s+(?:\p{Lu}[\p{L}.'’-]*|d[aeo]s?|van|von|de)){0,3}$/u, tidyName=s=>{s=s.replace(/["']/g,"").trim(); return /\b(?:office|team|department|journal|support|editors?|editorial|service|group|secretaria\p{L}*|serviços?|equipa|equipo)\b/iu.test(s)?s:s.split(/\s+/)[0]};
  function letter(text){
    let who="", mail=false; const keep=[], lines=text.replace(/\r/g,"").split("\n"); let seen=0;
    for(let i=0;i<lines.length;i++){
      const l=lines[i].trim(), h=/^(from|de|to|para|cc|sent|enviad[oa](?: em)?|date|data|fecha|subject|assunto|asunto)\s*:\s*(.*)$/i.exec(l);
      if(/^>/.test(l)) continue;
      if(h&&(seen<1||/^(?:from|de)$/i.test(h[1]))&&!/\?$/.test(l)){if(/^(?:from|de)$/i.test(h[1])){if(seen){break} const n=h[2].replace(/<.*$/,"").trim(); if(NAME.test(n.replace(/["']/g,""))) who=tidyName(n)} mail=true; continue}
      if(seen&&/^(?:on .{6,80} wrote|em .{6,80} escreveu|el .{6,80} escribió|-{2,}\s*(?:original message|mensagem original|forwarded)|_{8,})/i.test(l)) break;
      if(seen&&BYE.test(l)){mail=true; const n=lines.slice(i+1).map(s=>s.trim()).find(Boolean)||""; if(!who&&NAME.test(n)) who=tidyName(n); break}
      if(l) seen++; if(seen===1&&HELLO.test(l)) mail=true;
      keep.push(lines[i]);
    }
    return {who,mail,text:keep.join("\n")};
  }
  const ABBR=/(?:\b(?:figs?|dr|dra|prof|mr|mrs|ms|sr|sra|vs|e\.g|i\.e|no|approx|eqs?|refs?|sec|tab|ca|art|pp?|etc|et al|nr|n\.º)|\b\p{Lu})\.$/iu;
  function sentences(t){
    const out=[]; let head=false;
    for(const raw of t.split("\n")){
      const line=raw.trim(); if(!line){continue} if(HEAD.test(line)){head=true;continue}
      const b=BUL.exec(line), body=(b?b[1]:line), P=[]; if(head&&!b&&!MARK.test(line)) head=false;
      let cur=""; for(const p of (/\((?:1|a)\)[\s\S]*\((?:2|b)\)/.test(body)?body.replace(/(?:[,;]\s*)?(?:\b(?:and|e|y)\s+)?\(([1-9a-e])\)\s+(?=\p{L})/gu,(m,n)=>/^[1a]$/.test(n)?" ":"; "):body).split(/(?<=[.!?])\s+|(?:[,;]\s*|\s+)(?:and|but|also|e|y|mas|pero)\s+(?=(?:you (?:need|have|must|should)|we (?:need|have|must|should)|could you|can you|would you|please|don['’]t forget|podes|pode|temos de|precisamos|não te|puedes|hay que|tenemos que|por favor)(?!\p{L}))/iu)){cur=cur?cur+" "+p:p; if(!ABBR.test(cur)){P.push(cur);cur=""}} if(cur) P.push(cur);
      /* a line that runs on in the next one: emails are wrapped */
      const last=out[out.length-1]; if(!b&&!head&&last&&last.open&&/^\p{Ll}/u.test(P[0])){last.s+=" "+P.shift(); last.open=!/[.!?:;]$/.test(last.s)}
      P.forEach((s,i)=>out.push({s,item:head&&i===0,bullet:!!b&&i===0,open:i===P.length-1&&!/[.!?:;]$/.test(s)}));
    }
    return out;
  }
  const gerund=s=>s.replace(/^(\p{L}+)ing\b/iu,(m,x)=>[x,x+"e",x.replace(/(.)\1$/,"$1")].find(v=>verb(v))||m);
  const cap=s=>s.replace(/^\p{L}/u,c=>c.toUpperCase());
  /* "send me the file": to somebody who reads it later, "me" is the one who wrote */
  function turned(s,who){
    const to=who||"them";
    s=s.replace(/^(tell|ask|call|remind|phone|ring|inform|notify|contact|let|help|meet|join|text) me\b/i,(m,v)=>v+" "+to).replace(/^(\p{L}+) me\b(?! (?:if|when|how|that|what)\b)/iu,(m,v)=>who?v+" "+who:v).replace(/^(\p{L}+) me\b/iu,(m,v)=>v+" "+to)
      .replace(/ to me\b/gi,who?" to "+who:"").replace(/ with me\b/gi," with "+to);
    return s.replace(/^(\p{L}+[aeio]r)-(?:me|nos|lhe|lhes)\b/iu,"$1").replace(/^(\p{L}+)-(?:me|nos)\b/iu,"$1").replace(/^(\p{L}{2,}[aei]r)(?:me|nos)\b/iu,"$1");
  }
  const SPLIT=/(?:\s*[,;]\s+(?:and(?: then| also)?|then|also|e(?: também| depois)?|y(?: también| luego)?)?\s*|\s+(?:and(?: then| also)?|then|e(?: também| depois)?|y(?: también| luego)?)\s+)(?=\p{L})/iu;
  function parts(s,inf){
    const out=[]; let rest=s;
    for(;;){let hit=null, from=0;
      for(let n=0;n<12;n++){const m=SPLIT.exec(rest.slice(from)); if(!m) break; const i=from+m.index, r=rest.slice(i+m[0].length); if(does(r)||(inf&&R("^"+INF).test(r))){hit=[i,r];break} from=i+m[0].length}
      if(!hit) break; out.push(rest.slice(0,hit[0])); rest=hit[1]}
    out.push(rest); return out.map(x=>x.trim()).filter(Boolean);
  }
  function tidy(s){
    return s.replace(/\s+/g," ").replace(/^[\s,:;–-]+/,"").replace(/^(?:also|then|please|just|to|maybe|também|por favor|también|that|the following:?)\s+/i,"").replace(/[\s,]*(?:please|pls|thanks|thank you|por favor|obrigad[oa]|gracias|if (?:you can|possible)|when you (?:can|have (?:a )?(?:time|moment|minute))|asap|se possível|se puderes|quando puderes|cuando puedas|si puedes)?[\s.,;:!?…]*$/iu,"").trim();
  }
  const EMPTY=/^(?:help(?: (?:me|us|them|\p{Lu}\p{L}+))?(?: out)?(?: with (?:this|that|it))?|let (?:\p{L}+) know|know|see|do (?:it|this|that)|try|check|have a look|take a look|look|confirm|come|go|talk|speak|call (?:me|them)|think about it|keep in touch|stay in touch|ver|ir|ser|estar)$/iu;

  function find(text,o){
    const ctx={today:o.today,dates:o.dates}, T=letter(String(text||"")), list=[], seen=new Set(), S=sentences(T.text);
    const put=(phrase,s,inf,whole)=>{
      for(const p of whole?[phrase]:parts(phrase,inf)){
        const q=dated(tidy(p),ctx); let t=tidy(turned(tidy(q.text),T.who)); if(!/\s/.test(t)||EMPTY.test(t)) continue;
        if(t.length>200) t=t.slice(0,199).replace(/\s+\S*$/,"")+"…"; t=cap(t); const k=t.toLowerCase(); if(seen.has(k)) continue; seen.add(k); list.push({text:t,due:q.due,said:s.trim()});
      }
    };
    for(const {s,item,bullet} of S){
      if(list.length>=12) break; const s1=s.replace(HELLO,"").trim()||s, mk=MARK.exec(s1); if(mk){put(mk[1],s,false,true);continue} if(item){put(s1,s,false,true);continue}
      let done=false;
      for(const [re,test,how] of ASK){const m=re.exec(s1); if(!m) continue; let r=m[m.length-1]; if(how==="ing") r=gerund(r); if(test&&!test(r)) continue;
        /* what stood before it may be another request of its own ("Send the file, and please ask Lea") */
        const before=s1.slice(0,m.index).replace(/[\s,]+(?:and|e|y)?\s*$/i,""); if(does(before)&&!/^\p{L}+ (?:is|are|was)\b/iu.test(before)) put(before,s);
        if(how==="whole") put(s1,s,false,true); else put(r,s,!how&&R("^"+INF).test(r)&&!does(r)); done=true; break}
      if(done) continue;
      if((does(s1)&&!/\?$/.test(s1)&&(T.mail||!BENCH.has(s1.split(/\s/)[0].toLowerCase()))&&!/^(?:find|take care|look forward|let me know if you (?:have|need)|think|call for|follow (?:us|me)|register (?:here|now)|get (?:well|in touch)|join us)\b/i.test(s1))||DOPT.test(s1)){put(s1,s);continue}
      if(!T.who&&!T.mail) for(const re of OWN){const m=re.exec(s1); if(m&&(does(m[1])||R("^"+INF).test(m[1]))){put(m[1],s,R("^"+INF).test(m[1])&&!does(m[1]));break}}
    }
    return {list,who:T.who,mail:T.mail||!!T.who};
  }
  return {find,said};
})();
