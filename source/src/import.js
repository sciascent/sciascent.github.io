/* SciAscent: is there a paper in this text, link or screenshot?

   ImportKit.read(blob, tell)         reads the text in a picture on this device (ocr/worker.js); tell(0..1)
   ImportKit.look({text, subject, seen, lines})   finds a paper: a DOI, an arXiv number, the address of a publisher, a list of
                                      references (lib/refs.js), or the words that stand on the first page of an article.
                                      paper: true or false. Nothing else is looked for: dates, tasks, labels and the like were
                                      until 5.10.0, and were wrong too often
   ImportKit.fill(kind, found)        the fields of a form in Main: of a paper what was found, of a log entry or an idea the
                                      text as it came

   Nothing here asks the network anything. The form that follows shows what was found for the user to check. */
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
    let out = "", last = null; const wide = Math.max(...lines.map(l => l.x + l.w), 1);
    for (const l of lines) {
      const same = last && l.par === last.par && Math.abs(l.size - last.size) < last.size * .35 && last.x + last.w > wide * .62 && !/^[-•*]|^\d+[.)]\s/.test(l.text);
      out += !last ? l.text : same ? (/[\w/]-$/.test(out) && /^[a-z0-9]/.test(l.text) && /\S*(?:\/|https?:)\S*-$/.test(out) ? "" : " ") + l.text : "\n" + l.text; last = l;
    }
    return out;
  }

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
  const SITE = /\s+[|\u2013\u2014·-]\s+(?:[^|\u2013\u2014·]{2,60})$/;
  /* the page's title without the site's name */
  const bare = s => { s = String(s || "").replace(/\s+/g, " ").trim(); let t = s; for (let i = 0; i < 3 && SITE.test(t) && t.replace(SITE, "").length > 18; i++) t = t.replace(SITE, ""); return t.replace(/^(?:fwd?|re|check (?:this|out)):?\s+/i, "").replace(/^[[(]?(?:pdf|html)[\])]\s*/i, ""); };
  /* where papers are, and what a page of one says about itself: one of these words is in many texts, three of them are in an article */
  const HOME = /(?:^|[/.])(?:pubs\.[a-z]+|sciencedirect|springer|wiley|nature|pubmed|pmc|europepmc|biorxiv|medrxiv|chemrxiv|arxiv|jstage|mdpi|frontiersin|plos|tandfonline|academic\.oup|cell|science|pnas|elifesciences|semanticscholar|acs)\.(?:com|org|net|ac|jst|ncbi)\b|nlm\.nih\.gov\/(?:pmc|pubmed)\b/;
  const CUES = [/\b(?:abstract|resumo|resumen)\b/, /\b(?:keywords?|palavras[- ]chave|palabras clave)\b/, /\bet al\b/, /\bcite this\b|\bhow to cite\b|\bcited by\b/, /\breceived\b[\s\S]{0,120}\baccepted\b/, /\b(?:19|20)\d\d,\s*\d{1,4}(?:\s*\(\d+\))?\s*[,:]|\bvol(?:ume|\.)\s*\d+/,
    /\bcorresponding author|\bsupporting information\b|\bsupplementary\b/, /\bjournal\b|\bpreprint\b|\bopen access\b|\bpubmed\b|\bpmid\b/, /\bauthors?\b/, /\breferences\b/];

  /* ---------------------------------------------------------------- looking */
  /* text: what was shared or typed. seen: what was read in a picture, and lines: where. Only a paper is looked for */
  function look(src) {
    const tidy = s => String(s || "").replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").trim(), given = tidy(src.text), text = [given, tidy(src.seen)].filter(Boolean).join("\n"), L = text.split("\n").map(s => s.trim()).filter(Boolean), subject = bare(src.subject);
    const f = { given, subject, url: "", doi: "", pii: "", title: "", refs: Refs.parse(text) };
    const U = (text.match(/https?:\/\/[^\s<>"]+/g) || []).map(u => u.replace(/[.,;:)\]'"]+$/, "")); f.url = U[0] || "";
    for (const u of U) if ((f.doi = doiOf(u))) break;
    if (!f.doi) { const m = DOI.exec(text.replace(/doi\s*[.:]\s*org\s*\//gi, "doi.org/")); if (m) f.doi = trimDoi(m[0]); }
    const ax = !f.doi && /\barxiv:\s*(\d{4}\.\d{4,5})/i.exec(text); if (ax) f.doi = "10.48550/arxiv." + ax[1];
    const pii = /sciencedirect\.com\/.*\/pii\/([A-Z0-9]{16,})/i.exec(f.url); if (pii) f.pii = pii[1].toUpperCase();
    const low = (subject + " " + text).toLowerCase(); f.paper = !!(f.refs.length || f.doi || f.pii || HOME.test(f.url) || CUES.filter(c => c.test(low)).length >= 3);

    /* the title: the page's own, or the largest lines of the picture that stand together */
    if (src.lines && src.lines.length) {
      const big = src.lines.filter(l => l.text.replace(/[^\p{L}]/gu, "").length > 3), top = Math.max(...big.map(l => l.size), 0), at = big.findIndex(l => l.size > top * .8);
      if (at >= 0) { const T = [big[at]]; for (let i = at + 1; i < big.length && T.length < 6; i++) { const a = T[T.length - 1], b = big[i]; if (b.size > top * .68 && b.y - (a.y + a.h) < a.h * 1.1) T.push(b); else break; } f.title = T.map(l => l.text).join(" ").replace(/\s+/g, " ").slice(0, 300); }
    }
    if (!f.title) f.title = subject || (L.find(l => !/^https?:/.test(l) && /\p{L}{3}/u.test(l)) || "").slice(0, 300);
    return f;
  }

  /* ---------------------------------------------------------------- the fields of each form */
  const cut = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1).trim() + "…" : s; };
  function fill(kind, f) {
    if (kind === "paper") return { q: f.doi || (f.pii ? "pii:" + f.pii : "") || (f.paper || f.given ? cut(f.title, 250) : ""), alt: f.doi || f.pii ? cut(f.title, 250) : "" };
    /* anything else goes in the way it came: the text that was shared, and nothing that was read in a picture */
    const all = [f.subject && !f.given.toLowerCase().includes(f.subject.toLowerCase()) ? f.subject : "", f.given].filter(Boolean).join("\n");
    if (kind === "log") return { text: all.slice(0, 6000) };
    if (kind === "idea") { const first = all.split("\n").find(l => l.trim()) || ""; return { title: cut(first, 200), notes: all.trim() === first.trim() && first.length <= 200 ? "" : all.slice(0, 4000) }; }
    return {};
  }
  return { read, join, look, fill, stop };
})();
