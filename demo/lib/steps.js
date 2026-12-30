/* protocol steps from pasted text; used by the Protocols app and by Import in Main */
const DU={s:1,sec:1,secs:1,second:1,seconds:1,m:60,min:60,mins:60,minute:60,minutes:60,h:3600,hr:3600,hrs:3600,hour:3600,hours:3600};
/* the first duration mentioned in a step (ranges take the first value) */
function durIn(text){
  const t=String(text||"").toLowerCase();
  if(/\bovernight\b|\bo\/n\b/.test(t)) return 16*3600;
  const m=/(\d+(?:[.,]\d+)?)\s*(?:[-–]\s*\d+(?:[.,]\d+)?\s*)?(seconds?|secs?|s|minutes?|mins?|min|hours?|hrs?|h)\b/.exec(t);
  if(!m) return 0;
  return Math.round(parseFloat(m[1].replace(",","."))*DU[m[2]]);
}
const ST=(text,dur,warn)=>({id:uid(),text,dur:dur||0,warn:!!warn});
function stepsFromText(t){
  return String(t||"").split(/\n+/).map(l=>l.replace(/^\s*(?:step\s*\d+[.):]?\s*|\(?\d+[.)\]:]\s+|[-•*]\s+)/i,"").trim()).filter(Boolean).map(l=>ST(l,durIn(l),/caution|careful|warning|hazard|toxic|corrosive|flammable/i.test(l)));
}
