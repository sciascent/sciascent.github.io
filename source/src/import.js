/* SciAscent: what is this text, link or screenshot about?

   ImportKit.read(blob, tell)         reads the text in a picture on this device (ocr/worker.js); tell(0..1)
   ImportKit.look({text, subject, lines, shot})   finds what the apps can use in it: a DOI, a title, dates, a CAS number,
                                      a job in a queue, a command, protocol steps, what it asks somebody to do
                                      (lib/asks.js), references (lib/refs.js) ... and which kind of entry it looks like
   ImportKit.fill(kind, found)        the fields of a form in Main, filled from that

   Nothing here asks the network anything. It guesses; the form that follows shows every guess for the user to check. */
const ImportKit = (() => {
  "use strict";
  /* ---------------------------------------------------------------- reading a picture */
  let worker = null, n = 0; const jobs = new Map();
  function ask(buf, lang, tell) {
    if (!worker) {
      worker = new Worker("ocr/worker.js");
      worker.onmessage = e => { const m = e.data, j = jobs.get(m.id); if (!j) return; if (m.p != null) { j.tell(m.p); return; } jobs.delete(m.id); m.error ? j.no(new Error(m.error)) : j.ok(m.lines); };
      worker.onerror = () => { jobs.forEach(j => j.no(new Error("old"))); jobs.clear(); worker = null; };
    }
    return new Promise((ok, no) => { const id = ++n; jobs.set(id, { ok, no, tell }); worker.postMessage({ id, buf, lang }, [buf]); });
  }
  function stop() { if (worker) worker.terminate(); worker = null; jobs.forEach(j => j.no(new Error("stopped"))); jobs.clear(); }
  /* dark text on white, large enough: what the recogniser was taught on */
  async function ready(blob, more) {
    const u = URL.createObjectURL(blob), im = new Image(); im.src = u;
    try { await im.decode(); } catch (e) { throw new Error("That file is not a picture"); } finally { URL.revokeObjectURL(u); }
    const W = im.naturalWidth, H = im.naturalHeight, k = Math.min((W < 900 ? Math.min(3, 1400 / W) : 1) * (more || 1), (more ? 4400 : 3200) / Math.max(W, H)), c = document.createElement("canvas"); c.width = Math.round(W * k); c.height = Math.round(H * k);
    const g = c.getContext("2d", { willReadFrequently: true }); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = "high"; g.drawImage(im, 0, 0, c.width, c.height);
    const s = document.createElement("canvas"); s.width = s.height = 64; const q = s.getContext("2d", { willReadFrequently: true }); q.drawImage(c, 0, 0, 64, 64);
    const d = q.getImageData(0, 0, 64, 64).data, L = []; for (let i = 0; i < d.length; i += 4) L.push(.3 * d[i] + .59 * d[i + 1] + .11 * d[i + 2]); L.sort((a, b) => a - b);
    if (L[2048] < 100) { g.globalCompositeOperation = "difference"; g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); }
    const flat = L[409] !== undefined && L.filter(v => Math.abs(v - L[2048]) < 14).length > 2300;                /* mostly one plain colour: a screenshot or a page, not a photo */
    const out = await new Promise(r => c.toBlob(r, "image/png")); const h = c.height, w = c.width; c.width = 0;
    return { buf: await out.arrayBuffer(), w, h, k, shot: flat || (H / W > 1.9 && H / W < 2.5) };
  }
  const FOREIGN = /\b(n[aã]o|est[aã]o?|at[eé]|para|dos|das|uma|com|pelo|pela|ser[aá]|como|mais|sobre|tamb[eé]m|s[aã]o|los|las|una|por|del|con|m[aá]s|est[aá]n?|hasta|seg[uú]n)\b|[a-z](?:¢[ãa]?o|¢d|gdo|ao)\b/gi;
  async function read(blob, tell) {
    const t = tell || (() => {}); let p = await ready(blob), copy = p.buf.slice(0), lines = await ask(p.buf, "eng", v => t(v * .6));
    /* small print, or a whole page in one photo: once more, larger */
    const S = lines.map(l => l.size).sort((a, b) => a - b), mid = S[S.length >> 1] || 0;
    if (mid && mid < 21) { const q = await ready(blob, Math.min(2.6, 32 / mid)); if (q.k > p.k * 1.25) { const c2 = q.buf.slice(0), l2 = await ask(q.buf, "eng", v => t(.6 + v * .25)), sum = L => L.reduce((s, l) => s + l.conf * l.text.length, 0); if (sum(l2) > sum(lines)) { lines = l2; p = q; copy = c2; } } }
    t(.85);
    const text = lines.map(l => l.text).join(" "), hits = (text.match(FOREIGN) || []).length;
    if (hits > 3 && hits / Math.max(1, text.split(/\s+/).length) > .08) { const l2 = await ask(copy, "por", v => t(.85 + v * .15)); if (l2.length) lines = l2; }
    t(1);
    /* a phone's own status bar and buttons are not part of it */
    const tall = p.h / p.w > 1.7; lines = lines.filter(l => !(tall && p.shot && ((l.y + l.h < p.h * .045 && l.text.length < 40) || l.y > p.h * .965)) && l.conf > 30 && /[\p{L}\p{N}]{2}/u.test(l.text));
    return { lines, w: p.w, h: p.h, shot: p.shot, conf: lines.length ? lines.reduce((s, l) => s + l.conf * l.text.length, 0) / lines.reduce((s, l) => s + l.text.length, 0) : 0 };
  }
  /* one text from the lines: those of a paragraph run on, others start anew */
  function join(lines) {
    /* a terminal keeps its lines */
    const T = lines.map(l => l.text); if (T.some(t => command(t)) || queue(T).length) return T.join("\n");
    let out = "", last = null; const wide = Math.max(...lines.map(l => l.x + l.w), 1);
    for (const l of lines) {
      const same = last && l.par === last.par && Math.abs(l.size - last.size) < last.size * .35 && last.x + last.w > wide * .62 && !/^[-•*]|^\d+[.)]\s/.test(l.text);
      out += !last ? l.text : same ? (/[\w/]-$/.test(out) && /^[a-z0-9]/.test(l.text) && /\S*(?:\/|https?:)\S*-$/.test(out) ? "" : " ") + l.text : "\n" + l.text; last = l;
    }
    return out;
  }

  /* ---------------------------------------------------------------- dates */
  const MON = {}; "jan|feb,fev|mar|apr,abr|may,mai|jun|jul|aug,ago|sep,set|oct,out|nov|dec,dez,dic".split("|").forEach((a, i) => a.split(",").forEach(m => { MON[m] = i + 1; })); MON.ene = 1;
  const mon = s => MON[s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").slice(0, 3)] || 0;
  const NAME = "(jan(?:uary|eiro)?|ene(?:ro)?|feb(?:ruary|rero)?|fev(?:ereiro)?|mar(?:ch|ço|co|zo)?|apr(?:il)?|abr(?:il)?|may|mai(?:o)?|mayo|june?|jun(?:ho|io)|july?|jul(?:ho|io)|aug(?:ust)?|ago(?:sto)?|sept?(?:ember|tiembre)?|set(?:embro)?|oct(?:ober|ubre)?|out(?:ubro)?|nov(?:ember|embro|iembre)?|dec(?:ember)?|dez(?:embro)?|dic(?:iembre)?)\\.?";
  const iso = (y, m, d) => { y = +y; if (y < 100) y += 2000; const t = new Date(Date.UTC(y, m - 1, d)); return y > 1990 && y < 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === +d ? t.toISOString().slice(0, 10) : ""; };
  /* every date in the text, where it is, and the words around it */
  function dates(text, today) {
    const out = [], add = (m, d) => { if (d && !out.some(x => x.at <= m.index && x.at + x.len > m.index)) out.push({ date: d, at: m.index, len: m[0].length }); }; let m;
    const each = (re, f) => { re = new RegExp(re, "gi"); while ((m = re.exec(text))) f(m); };
    each("\\b(20\\d\\d)[-/.](\\d{1,2})[-/.](\\d{1,2})\\b", m => add(m, iso(m[1], +m[2], +m[3])));
    each("\\b(\\d{1,2})(?:st|nd|rd|th|º|\\.º)?\\s*(?:[-–]\\s*\\d{1,2}\\s*)?(?:of\\s+|de\\s+)?" + NAME + "(?:,?\\s+(?:de\\s+|del\\s+)?(20\\d\\d))?(?![\\p{L}\\d])".replace("\\p{L}", "a-z"), m => { const y = m[3], a = iso(y || today.slice(0, 4), mon(m[2]), +m[1]); add(m, !y && a && a < today ? iso(+today.slice(0, 4) + 1, mon(m[2]), +m[1]) : a); });
    each("\\b" + NAME + "\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*[-–]\\s*\\d{1,2})?(?:,?\\s+(20\\d\\d))?(?!\\d)", m => { const y = m[3], a = iso(y || today.slice(0, 4), mon(m[1]), +m[2]); add(m, !y && a && a < today ? iso(+today.slice(0, 4) + 1, mon(m[1]), +m[2]) : a); });
    each("\\b(\\d{1,2})[/.](\\d{1,2})[/.](20\\d\\d|\\d\\d)\\b", m => add(m, +m[2] > 12 ? iso(m[3], +m[1], +m[2]) : iso(m[3], +m[2], +m[1])));      /* day first, unless that cannot be */
    out.sort((a, b) => a.at - b.at); let end = 0;
    out.forEach(x => { const from = Math.max(end, x.at - 90); end = x.at + x.len; x.before = text.slice(from, x.at).split(/\n/).pop().toLowerCase(); x.after = text.slice(x.at + x.len, x.at + x.len + 40).split(/\n/)[0].toLowerCase(); });
    return out;
  }
  function clock(s) {
    let m = /\b([01]?\d|2[0-3])\s*[:h.]\s*([0-5]\d)\b(?!\s*[/.]\d)\s*(am|pm)?/i.exec(s); const h = (a, p) => String(p && /pm/i.test(p) && a < 12 ? a + 12 : p && /am/i.test(p) && a === 12 ? 0 : a).padStart(2, "0");
    if (m) return h(+m[1], m[3]) + ":" + m[2]; m = /\b(1[0-2]|[1-9])\s*(am|pm)\b/i.exec(s); return m ? h(+m[1], m[2]) + ":00" : /\bmidnight\b|meia-noite/i.test(s) ? "23:59" : "";
  }
  const DUE = /deadline|due|clos(?:es?|ing)|submi(?:t|ssion)|until|before|no later|ends?\b|prazo|at[eé]\b|submiss|encerra|termina|fecho|l[ií]mite|cierre|plazo|entrega|apply by/i;
  const NOTDUE = /publish|received|accepted|revised|posted|updated|printed|notification|notifica|results?|published online|publicad/i;

  /* ---------------------------------------------------------------- links and identifiers */
  const DOI = /\b10\.\d{4,9}\/[^\s"<>|{}\\^\[\]`]+/i;
  const trimDoi = d => { d = d.replace(/[.,;:'"\u2019\u201d]+$/, ""); while (/\)$/.test(d) && (d.match(/\(/g) || []).length < (d.match(/\)/g) || []).length) d = d.slice(0, -1).replace(/[.,;:]+$/, ""); return d.replace(/\/(?:abstract|full|pdf|epdf|html|meta|fulltext)$/i, "").replace(/(10\.1101\/[\d.]+)v\d+.*$/i, "$1").toLowerCase(); };
  /* publishers whose address holds the DOI in another form */
  function doiOf(url) {
    let u; try { u = new URL(url); } catch (e) { return ""; } const h = u.hostname.replace(/^www\./, ""); let p = u.pathname, m; try { p = decodeURIComponent(p); } catch (e) { /* as it is */ }
    if ((m = DOI.exec(p))) return trimDoi(m[0]);
    for (const v of u.searchParams.values()) if ((m = DOI.exec(v))) return trimDoi(m[0]);
    if (/(^|\.)nature\.com$/.test(h) && (m = /\/articles\/([a-z0-9-]+)/i.exec(p))) return "10.1038/" + m[1].toLowerCase();
    if (/(^|\.)arxiv\.org$/.test(h) && (m = /\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5})/.exec(p))) return "10.48550/arxiv." + m[1];
    if (/^pubs\.rsc\.org$/.test(h) && (m = /\/([a-z]\d[a-z]{2}\d{5}[a-z0-9])(?:\/|$)/i.exec(p))) return "10.1039/" + m[1].toLowerCase();
    if (/^elifesciences\.org$/.test(h) && (m = /\/articles\/(\d+)/.exec(p))) return "10.7554/elife." + m[1].padStart(5, "0");
    return "";
  }
  const casOk = c => { const d = c.replace(/-/g, ""); let s = 0; for (let i = 0; i < d.length - 1; i++) s += (d.length - 1 - i) * +d[i]; return s % 10 === +d[d.length - 1]; };
  const SITE = /\s+[|\u2013\u2014·-]\s+(?:[^|\u2013\u2014·]{2,60})$/;
  /* the page's title without the site's name */
  const bare = s => { s = String(s || "").replace(/\s+/g, " ").trim(); let t = s; for (let i = 0; i < 3 && SITE.test(t) && t.replace(SITE, "").length > 18; i++) t = t.replace(SITE, ""); return t.replace(/^(?:fwd?|re|check (?:this|out)):?\s+/i, "").replace(/^[[(]?(?:pdf|html)[\])]\s*/i, ""); };
  const MAKERS = ["Sigma-Aldrich", "Merck", "Supelco", "Thermo Scientific", "Thermo Fisher", "Invitrogen", "Gibco", "Fisher Scientific", "Acros Organics", "Alfa Aesar", "TCI", "Fluka", "Roche", "New England Biolabs", "NEB", "Bio-Rad", "Qiagen", "Promega", "Abcam", "Cell Signaling", "VWR", "Carl Roth", "Panreac", "Cytiva", "GE Healthcare", "NZYTech", "GenScript", "Addgene", "Takara", "Agilent", "Avanti", "Cayman", "Santa Cruz", "BD Biosciences", "Eppendorf", "Honeywell", "J.T.Baker", "Scharlau", "Fluorochem", "abcr", "BLD Pharm", "Enamine"];
  const TOOLS = [["GROMACS", /^gmx(?:_mpi)?\b/], ["Slurm", /^(?:sbatch|squeue|scancel|sacct|srun|salloc|sinfo|scontrol|seff)\b/], ["AMBER", /^(?:pmemd|sander|cpptraj|tleap|antechamber|parmchk2|parmed)\b/], ["CP2K", /^cp2k\b/], ["Gaussian", /^(?:g16|g09|formchk|cubegen)\b/], ["PLUMED", /^plumed\b/], ["VMD", /^vmd\b/], ["Git", /^git\b/], ["Python", /^(?:python3?|pip3?|conda|mamba|jupyter)\b/], ["Bash", /^(?:ssh|scp|rsync|cd|ls|cp|mv|mkdir|tar|grep|awk|sed|find|for|cat|chmod|export|module|mpirun|mpiexec|wget|curl|nohup|tail|head|qsub|qstat|apt|sudo|make|cmake|source|\.\/)/]];
  /* a command line, without its prompt */
  function command(l) {
    const p = /^\s*(?:[\w.-]+@[\w.@-]+[:~][^$#%>]*|\([\w.-]+\)\s*[^$#%]*|~?[\w/.-]*)?[$#%>]\s+(\S.*)$/.exec(l), s = (p ? p[1] : l).trim(), t = TOOLS.find(x => x[1].test(s));
    return t && (p || /\s-{1,2}\w|\||\s\S+\.\w{2,4}\b|&&/.test(s)) || (p && /^[a-z][\w./-]*(?:\s|$)/.test(s)) ? { cmd: s, tool: t ? t[0] : "" } : null;
  }
  /* rows of squeue, by its header or by their look */
  function queue(lines) {
    const out = [], ST = { R: "running", PD: "queued", CG: "running", CF: "queued", S: "queued" };
    for (const l of lines) {
      const m = /^\s*(\d{4,10}(?:_\d+)?)\s+(\S+)\s+(.+?)\s+(R|PD|CG|CF|S)\s+((?:\d+-)?\d{1,2}(?::\d{2}){1,2})\s+(\d+)\b\s*(.*)$/.exec(l); if (!m) continue;
      const mid = m[3].trim().split(/\s+/), user = mid.length > 1 ? mid.pop() : ""; out.push({ jobid: m[1], part: m[2], name: mid.join("_").replace(/_+/g, "_"), user, status: ST[m[4]], nodes: +m[6] });
    }
    return out;
  }
  const VERB = /^(?:add|incubate|mix|centrifuge|spin|wash|resuspend|transfer|heat|cool|vortex|pipette|dissolve|discard|remove|elute|load|run|dilute|filter|stir|place|collect|prepare|equilibrate|pellet|sonicate|dry|weigh|adjust|aliquot|store|measure|repeat|adicionar|incubar|misturar|centrifugar|lavar|ressuspender|transferir|aquecer|dissolver|agitar)\b/i;

  /* ---------------------------------------------------------------- looking */
  function look(src) {
    const today = src.today || new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    const text = String(src.text || "").replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").trim(), L = text.split("\n").map(s => s.trim()).filter(Boolean), subject = bare(src.subject);
    const f = { text, subject, url: "", doi: "", title: "", dates: dates(text + "\n" + (src.subject || ""), today), today };
    const U = (text.match(/https?:\/\/[^\s<>"]+/g) || []).map(u => u.replace(/[.,;:)\]'"]+$/, "")); f.url = U[0] || "";
    for (const u of U) if ((f.doi = doiOf(u))) break;
    if (!f.doi) { const m = DOI.exec(text.replace(/doi\s*[.:]\s*org\s*\//gi, "doi.org/")); if (m) f.doi = trimDoi(m[0]); }
    const ax = !f.doi && /\barxiv:\s*(\d{4}\.\d{4,5})/i.exec(text); if (ax) f.doi = "10.48550/arxiv." + ax[1];
    const pii = /sciencedirect\.com\/.*\/pii\/([A-Z0-9]{16,})/i.exec(f.url); if (pii) f.pii = pii[1].toUpperCase();
    const pdb = /rcsb\.org\/(?:structure|3d-view)\/([0-9][A-Za-z0-9]{3})\b/i.exec(f.url) || /\bPDB(?:\s*(?:ID|code|entry))?\s*[:#]?\s*([1-9][A-Za-z0-9]{3})\b/.exec(text); if (pdb && /[A-Za-z]/.test(pdb[1])) f.pdb = pdb[1].toUpperCase();

    /* the title: the page's own, or the largest lines of the picture that stand together */
    if (src.lines && src.lines.length) {
      const big = src.lines.filter(l => l.text.replace(/[^\p{L}]/gu, "").length > 3), top = Math.max(...big.map(l => l.size), 0), at = big.findIndex(l => l.size > top * .8);
      if (at >= 0) { const T = [big[at]]; for (let i = at + 1; i < big.length && T.length < 6; i++) { const a = T[T.length - 1], b = big[i]; if (b.size > top * .68 && b.y - (a.y + a.h) < a.h * 1.1) T.push(b); else break; } f.title = T.map(l => l.text).join(" ").replace(/\s+/g, " ").slice(0, 300); }
    }
    if (!f.title) f.title = subject || (L.find(l => !/^https?:/.test(l) && /\p{L}{3}/u.test(l)) || "").slice(0, 300);

    const cas = (text.match(/\b\d{2,7}-\d{2}-\d\b/g) || []).find(casOk); if (cas) f.cas = cas;
    f.lot = (/\b(?:lot|batch|lote)\b\s*(?:no\.?|nr\.?|number|n[º°o]\.?|#)?\s*[:#.]?\s*([A-Z0-9][A-Z0-9-]{3,19})\b/i.exec(text) || [])[1] || "";
    f.maker = MAKERS.find(m => new RegExp("(^|[^a-z])" + m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[- ]/g, "[-\\s\u00ad]*") + "(?![a-z])", m === "NEB" || m === "TCI" || m === "VWR" ? "" : "i").test(text)) || "";
    const ref = /\b(?:cat(?:alog(?:ue)?)?\.?\s*(?:no\.?|number|#)?|ref\.?|product\s*(?:no\.?|number)?|art\.?\s*(?:no\.?|nr\.?))\s*[:#.]?\s*([A-Z0-9][A-Z0-9.-]{3,19})\b/i.exec(text) || /\b([A-Z]\d{4,5}-\d+(?:MG|G|KG|ML|L|UG|UN|KU))\b/.exec(text); f.ref = ref && /\d/.test(ref[1]) ? ref[1] : "";
    const amt = /(?:^|\s)(\d+(?:[.,]\d+)?)\s*(kg|mg|µg|ug|g|mL|ml|µL|uL|L|units?|U)\b(?!\s*\/)/m.exec(text.replace(/\d+(?:[.,]\d+)?\s*g\s*\/\s*mol/gi, "")); if (amt) f.amount = { qty: parseFloat(amt[1].replace(",", ".")), unit: ({ ml: "mL", uL: "µL", ug: "mg", unit: "U", units: "U" })[amt[2]] || amt[2] }; if (amt && /^(?:ug|µg)$/.test(amt[2])) f.amount = { qty: f.amount.qty / 1000, unit: "mg" };
    const ex = f.dates.find(d => /exp(?:iry|ires|\.)?|best before|use by|val(?:idade|\.)?|retest|cad(?:ucidad)?/.test(d.before.slice(-24))) || null, em = !ex && new RegExp("\\b(?:exp(?:iry|ires|\\.)?|val(?:idade|\\.)?)(?:\\s*date)?\\s*[:.]?\\s*(?:(\\d{1,2})[/.-](20\\d\\d)|(20\\d\\d)[/.-](\\d{1,2})(?![-/.\\d])|" + NAME + "\\s*(20\\d\\d))", "i").exec(text);
    f.exp = ex ? ex.date : em ? (() => { const y = +(em[2] || em[3] || em[6]), m = +(em[1] || em[4]) || mon(em[5] || ""); return y && m ? new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) : ""; })() : "";

    f.cmds = L.map(command).filter(Boolean); f.jobs = queue(L); f.refs = Refs.parse(text);
    const asks = f.refs.length ? { list: [], who: "", mail: false } : Asks.find(text, { today, dates }); f.todos = asks.list; f.who = asks.who; f.mail = asks.mail || (!!subject && !f.url);
    f.steps = L.filter(l => /^(?:step\s*\d+|\(?\d{1,2}[.)\]:]\s+\S)/i.test(l) || VERB.test(l)).length;
    /* the date that matters: the first still to come that the text calls a deadline, else the first to come */
    /* "deadline: 26 March 2007" on a page that speaks of next year: the year was misread. Same day, in the year of the others, and say so */
    const old = f.dates.find(d => d.date < today && DUE.test(d.before) && !NOTDUE.test(d.before.slice(-60))), next = f.dates.filter(d => d.date >= today).map(d => d.date).sort()[0];
    if (old && next && src.lines && !f.dates.some(d => d.date >= today && DUE.test(d.before) && !NOTDUE.test(d.before.slice(-60)))) { let y = +next.slice(0, 4), d = y + old.date.slice(4); if (d < today) d = y + 1 + old.date.slice(4); old.date = d; old.guess = true; }
    const ahead = f.dates.filter(d => d.date >= today && !NOTDUE.test(d.before.slice(-60))); f.due = ahead.find(d => DUE.test(d.before)) || ahead.find(d => DUE.test(d.after)) || ahead[0] || null; if (f.due) f.due.time = clock(f.due.after + " " + f.due.before.slice(-24));

    /* which kind of entry it looks like: points, highest first */
    const low = (text + " " + subject + " " + f.url).toLowerCase(), S = { log: 1, todo: 0, idea: .5, paper: 0, deadline: 0, job: 0, cmd: 0, item: 0, protocol: 0 }, words = low.split(/\s+/).length;
    if (f.doi || f.pii) S.paper += 6; if (/\b(?:abstract|journal|et al\.?|cite this|published|volume|issue|authors?|peer.review|preprint|biorxiv|pubmed|pmid)\b/.test(low)) S.paper += 1.5; if (/pubs\.|sciencedirect|springer|wiley|nature\.com|pubmed|ncbi\.nlm|biorxiv|chemrxiv|arxiv|jstage|mdpi|frontiersin|plos|tandfonline|academic\.oup|cell\.com|science\.org|pnas\.org/.test(f.url)) S.paper += 3;
    if (f.due) { S.deadline += 1; if (DUE.test(f.due.before) || DUE.test(f.due.after)) S.deadline += 3; if (/deadline|call for|candidatura|applications?|prazo|abstract submission|registration|concurso|grant|fellowship/.test(low)) S.deadline += 2; } if (f.doi && !/deadline|prazo/.test(low)) S.deadline = Math.min(S.deadline, 2);
    /* an email or a chat that asks for something; in a long text that is no letter "we need to" is a way of speaking */
    if (f.todos.length) { S.todo = 3.3 + Math.min(2.4, f.todos.length * .9) + (f.mail ? .6 : 0); if (!f.mail && words > 350) S.todo *= .45; if (f.steps >= 3) S.todo *= .6; }
    if (f.refs.length) S.paper += 9;
    if (f.jobs.length) S.job += 6; if (/\bslurm|squeue|sbatch\b/.test(low)) S.job += 1;
    if (f.cmds.length) S.cmd += 3.5 + Math.min(1.5, f.cmds.length * .5);
    if (f.cas) S.item += 4; if (f.lot) S.item += 2.5; if (f.maker) S.item += 1; if (f.ref) S.item += 1; if (f.exp) S.item += 1; if (words > 120) S.item *= .5;
    if (f.steps >= 3) S.protocol += 2.5 + Math.min(3, f.steps * .4); if (/\bprotocol|procedure|materials and methods\b/.test(low)) S.protocol += 1;
    f.rank = Object.keys(S).sort((a, b) => S[b] - S[a]); f.score = S; f.sure = S[f.rank[0]] >= 3;
    return f;
  }

  /* ---------------------------------------------------------------- the fields of each form */
  const cut = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1).trim() + "…" : s; };
  function fill(kind, f) {
    const link = f.url && !f.text.includes(f.url) ? "\n" + f.url : "", all = [f.subject && !f.text.toLowerCase().includes(f.subject.toLowerCase()) ? f.subject : "", f.text].filter(Boolean).join("\n");
    if (kind === "log") return { text: f.plain ? "" : all.slice(0, 6000) };
    if (kind === "todo") {
      const from = f.who ? "Email from " + f.who : f.mail ? "Email" + (f.subject && f.subject.length < 60 ? ": " + f.subject : "") : "";
      const note = x => x.said && x.said.replace(/\W/g, "").length > x.text.replace(/\W/g, "").length + 12 ? cut(x.said, 400) : "";
      return { from, url: f.url, todos: f.todos.length ? f.todos.map(x => ({ text: x.text, due: x.due, notes: note(x) })) : [{ text: cut(f.title || f.url, 200), due: f.due ? f.due.date : "", notes: f.text.length > 200 ? f.text.slice(0, 1500) : "" }] };
    }
    if (kind === "idea") return { title: cut(f.title || f.url, 200), notes: (all === f.title ? "" : all).slice(0, 4000) + link };
    if (kind === "paper") return { q: f.doi || (f.pii ? "pii:" + f.pii : "") || cut(f.title, 250), alt: f.doi || f.pii ? cut(f.title, 250) : "" };
    if (kind === "deadline") {
      const low = (f.text + " " + f.subject).toLowerCase(), k = /fellowship|bolsa|postdoc|msca|beca/.test(low) ? "fellowship" : /manuscript|revis(?:ion|ed version|ão do artigo)|resubmi|peer.review|review(?:er)? (?:invitation|report)|artigo|galley|proofs\b/.test(low) ? "paper" : /abstract|conference|symposium|workshop|congress|resumo/.test(low) ? "abstract" : /grant|call|funding|concurso|candidatura|financiamento/.test(low) ? "grant" : /report|relat[oó]rio|informe/.test(low) ? "report" : "other";
      return { title: cut(f.title, 160), date: f.due ? f.due.date : "", time: f.due ? f.due.time : "", kind: k, url: f.url, notes: f.dates.length > 1 || f.text.length > 160 ? f.text.slice(0, 1500) : "" };
    }
    if (kind === "job") { const j = f.jobs[0] || {}; return { name: j.name || cut(f.title, 80), jobid: j.jobid || "", status: j.status || "", nodes: j.nodes || "", notes: f.jobs.length > 1 ? "Also in the picture: " + f.jobs.slice(1, 9).map(x => x.name + " (" + x.jobid + ")").join(", ") : "" }; }
    if (kind === "cmd") { const c = f.cmds[0]; return { cmd: f.cmds.length ? f.cmds.map(x => x.cmd).join("\n") : f.text.slice(0, 2000), tool: c ? c.tool : "", title: "" }; }
    if (kind === "item") {
      /* the name: the largest line that is not the maker's, a number or a warning */
      const bad = l => !/\p{L}{3}/u.test(l) || (f.maker && l.toLowerCase().includes(f.maker.toLowerCase())) || /^(?:cas|lot|batch|exp|store|cat|ref|product|made in|danger|warning|for r|r&d|https?|www)/i.test(l) || (f.lot && l.includes(f.lot));
      const T = f.title && !bad(f.title) ? f.title : (f.lines || []).filter(l => !bad(l.text)).sort((a, b) => b.size - a.size).map(l => l.text)[0] || f.text.split("\n").find(l => !bad(l)) || f.title;
      return { name: cut(T, 160), cas: f.cas || "", lot: f.lot, sup: f.maker, cat: f.ref, qty: f.amount ? f.amount.qty : "", unit: f.amount ? f.amount.unit : "", exp: f.exp };
    }
    if (kind === "protocol") {
      const L = f.text.split("\n").map(s => s.trim()).filter(Boolean), at = L.findIndex(l => /^(?:step\s*1\b|\(?1[.)\]:]\s)/i.test(l) || VERB.test(l)), num = L.filter(l => /^\(?\d{1,2}[.)\]:]\s/.test(l)).length > 2, out = [];
      for (const l of at > 0 ? L.slice(at) : L) if (num && out.length && !/^\(?\d{1,2}[.)\]:]\s|^step\s*\d/i.test(l)) out[out.length - 1] += " " + l; else out.push(l);
      return { title: cut(at > 0 && !f.subject ? f.title || L[0] : f.title, 160), steps: out.join("\n"), source: f.url || (f.doi ? "https://doi.org/" + f.doi : "") };
    }
    return {};
  }
  return { read, join, look, fill, stop };
})();
