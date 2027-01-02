/* SciAscent: your work as ordinary files, in folders by project, for the private repository on GitHub (suite-github.js sends them).
   Backups are for the app to read back; these are for you: Markdown, CSV, BibTeX, scripts, structures and input files.

     SuiteWork.KINDS                 what can be switched on and off, {key: name}
     SuiteWork.build(kinds, had)     -> [{path, text} | {path, data (a Blob)} | {path, sig, make}], the whole set, always in the same words
                                     for the same data, so that nothing is sent again without a reason. make() is asked only when sig,
                                     which says what the file is made from, is not the one in had[path].s
     SuiteWork.folder(name)          the folder of a project, "Projects/PET-models"

   Where a thing goes: into the project it is put in, or the one it is tied to on the map, or General/. A project that has other
   things tied to it lists them in its README, with links. */
(function () {
  "use strict";
  const KINDS = { notebook: "Notebook, ideas, to-dos, deadlines, protocols, pipelines", papers: "Papers", scripts: "Job scripts, commands", structures: "Structures and QM/MM", data: "Calculations, benchmarks, assays, schemes", lab: "Inventory" };
  const BIG = 10e6, V = 1;                                     /* V goes up when files are written differently */
  const arr = v => Array.isArray(v) ? v : [], obj = v => v && typeof v === "object" && !Array.isArray(v) ? v : {}, S = v => v == null ? "" : String(v), ok = x => x && typeof x === "object" && !Array.isArray(x);
  const read = k => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }, norm = p => S(p).trim().toLowerCase();
  const L = (k, f) => { const v = read(k); return arr(f ? obj(v)[f] : v).filter(ok); };
  const day = ms => { const d = new Date(+ms); if (!+ms || isNaN(d)) return ""; d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); }, iso = ms => +ms && Math.abs(+ms) < 8e15 ? new Date(+ms).toISOString().slice(0, 19) + "Z" : "";
  const n = (x, w, ws) => `${x} ${x === 1 ? w : ws || w + "s"}`, one = s => S(s).replace(/\s*\n+\s*/g, " ").trim(), cell = s => one(s).replace(/\|/g, "\\|"), big = x => Number(x).toLocaleString("en-GB"), cap = s => S(s).replace(/^./, c => c.toUpperCase());
  const fnv = s => { let h = 0x811c9dc5; s = S(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36) + s.length.toString(36); };
  /* a name that works in any folder and in a shell */
  const slug = (s, max) => S(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}._+-]+/gu, "-").replace(/-*([._])-*/g, "$1").replace(/-{2,}/g, "-").replace(/^[-.]+|[-.]+$/g, "").slice(0, max || 70).replace(/[-.]+$/, "") || "untitled";
  const csv = (cols, rows) => { const q = v => { v = S(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }; return [cols, ...rows].map(r => r.map(q).join(",")).join("\n") + "\n"; };
  const md = lines => lines.flat(9).filter(x => x != null).join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n", link = (t, p) => `[${S(t).replace(/([\[\]])/g, "\\$1")}](${p.split("/").map(encodeURIComponent).join("/")})`;
  const byDate = (a, b) => (S(b.date) < S(a.date) ? -1 : S(b.date) > S(a.date) ? 1 : 0) || (b.added || 0) - (a.added || 0) || (S(a.id) < S(b.id) ? -1 : 1);
  const LOGK = { note: "Note", result: "Result", problem: "Problem", fix: "Fix", decision: "Decision", idea: "Idea" }, MEET = { group: "Group meeting", supervision: "Supervision", collab: "Collaboration", seminar: "Seminar or talk", oneone: "One-to-one", other: "Meeting" }, STAGE = { spark: "Sparks", explore: "Exploring", doing: "Doing", done: "Done" };
  const LOGI = ["Bottom", "Top", "logEC50", "Hill slope"], MODEL = { mm: ["Michaelis-Menten", "Vmax", "Km"], subinh: ["Michaelis-Menten with substrate inhibition", "Vmax", "Km", "Ki"], hill: ["Hill", "Vmax", "K½", "n"], binding: ["One-site binding", "Bmax", "Kd"], linear: ["Linear standard curve", "Intercept", "Slope"], dose: ["Dose-response", ...LOGI], logistic: ["Four-parameter standard curve", ...LOGI], decay: ["Exponential decay", "Span", "k", "Plateau"], assoc: ["One-phase association", "Y0", "Plateau", "k"] };
  const dur = s => { s = +s || 0; const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = Math.round(s % 60); return [h && h + " h", m && m + " min", x && x + " s"].filter(Boolean).join(" "); };

  /* ---------------------------------------------------------------- the projects, and where each thing belongs */
  function places() {
    const cc = obj(read("controlcenter.v1")), pr = obj(cc.projects), was = {}, P = new Map(), hp = obj(read("hpctracker.v1")), allocs = arr(hp.allocs).filter(ok); let hpc = {};
    try { hpc = window.SuiteLink ? window.SuiteLink.hpcKeys() : {}; } catch (e) { /* none */ }
    for (const k in pr) arr(obj(pr[k]).was).forEach(w => { if (!pr[w]) was[w] = k; });
    const at = p => { let k = norm(p); if (!k) return ""; k = was[k] || k; if (hpc[k]) return ""; if (!P.has(k)) P.set(k, { key: k, name: S(obj(pr[k]).name) || S(p).trim(), kw: arr(obj(pr[k]).kw).map(S).filter(Boolean) }); return k; };
    Object.keys(pr).forEach(k => { if (!hpc[k]) at(k); });
    for (const [k, f] of [["researchlog.v1", "entries"], ["ideaboard.v1"], ["deadlines.v1", "items"], ["deadlines.v1", "todos"], ["protocols.v1", "protocols"], ["protocols.v1", "runs"], ["pipelines.v1", "pipelines"], ["pipelines.v1", "runs"], ["paperlib.v1", "papers"], ["jobscripts.v1", "items"], ["cmdvault.v1", "cmds"], ["structlib.v1", "items"], ["structlib.v1", "preps"], ["hpctracker.v1", "jobs"], ["benchlog.v1", "runs"], ["assays.v1", "assays"]]) L(k, f).forEach(x => at(x.proj));
    const ties = {}; arr(cc.ties).forEach(t => { if (ok(t) && t.n && t.p) { const k = at(t.p); if (k) (ties[t.n] = ties[t.n] || []).push(k); } });
    /* the hours of an HPC project that only one project has: what ran in them is of that project */
    const ran = {}; allocs.forEach(a => { const h = norm(a.name), k = at(a.proj); if (h) (ran[h] = ran[h] || new Set()).add(k || "?"); });
    return { P, of: (x, ref) => at(x.proj) || arr(ties[ref])[0] || (x.hpc && ran[norm(x.hpc)] && ran[norm(x.hpc)].size === 1 && ![...ran[norm(x.hpc)]].includes("?") ? [...ran[norm(x.hpc)]][0] : "") || (norm(x.proj) && ran[norm(x.proj)] && ran[norm(x.proj)].size === 1 && ![...ran[norm(x.proj)]].includes("?") ? [...ran[norm(x.proj)]][0] : ""), also: (ref, home) => arr(ties[ref]).filter(k => k !== home) };
  }
  const folders = P => { const used = new Set(), out = new Map(); [...P.values()].sort((a, b) => a.key < b.key ? -1 : 1).forEach(p => { let d = slug(p.name), k = d, i = 2; while (used.has(k.toLowerCase())) k = d + "-" + i++; used.add(k.toLowerCase()); out.set(p.key, "Projects/" + k); }); return out; };
  function folder(name) { const { P } = places(), k = norm(name), F = folders(P); return F.get(k) || F.get([...P.keys()].find(x => norm(P.get(x).name) === k)) || ""; }

  /* ---------------------------------------------------------------- everything, file by file */
  async function build(kinds, had) {
    const on = k => !kinds || kinds[k] !== false; had = obj(had);
    const W = places(), D = folders(W.P), dir = k => k ? D.get(k) : "General", out = new Map(), box = new Map();                    /* box: project -> what its README lists */
    const page = k => { if (!box.has(k)) box.set(k, { n: {}, files: [], also: [], open: [], due: [] }); return box.get(k); };
    [...W.P.keys()].forEach(page);
    const free = p => { const m = /^(.*?)(\.[A-Za-z0-9.]+)?$/.exec(p.split("/").pop()), base = p.slice(0, p.length - p.split("/").pop().length); let q = p, i = 2; while (out.has(q.toLowerCase())) q = base + m[1] + "-" + i++ + (m[2] || ""); return q; };
    const put = (path, x) => { path = free(path); out.set(path.toLowerCase(), { path, ...(typeof x === "string" ? { text: x } : x) }); return path; };
    const group = (list, kind) => { const by = new Map(); list.forEach(x => { const ref = kind + "|" + x.id, k = W.of(x, ref); if (!by.has(k)) by.set(k, []); by.get(k).push(x); W.also(ref, k).forEach(o => page(o).also.push([x, kind, k])); }); return [...by].sort((a, b) => a[0] < b[0] ? -1 : 1); };
    const count = (k, what, m) => { if (m) page(k).n[what] = (page(k).n[what] || 0) + m; }, file = (k, sec, title, path, sub) => page(k).files.push([sec, title, path, sub || ""]), at = new Map();

    if (on("notebook")) {
      const all = L("researchlog.v1", "entries"), PH = window.SuitePhotos;
      const act = a => `- [${a.done ? "x" : " "}] ${one(a.text)}${a.owner ? ` (${a.owner})` : ""}${a.due ? `, due ${a.due}` : ""}`;
      for (const [k, E] of group(all, "entries")) {
        const d = dir(k), logs = E.filter(e => e.kind !== "meeting").sort(byDate), meets = E.filter(e => e.kind === "meeting").sort(byDate), months = new Map();
        const pics = (e, up) => { const I = PH ? PH.clean(e.photos) : []; return I.map(id => { const p = `${d}/notebook/photos/${id}.jpg`; if (!out.has(p.toLowerCase())) put(p, { sig: id, make: async () => { const x = await PH.get(id); return x && x.blob || null; } }); return `![](${up}photos/${id}.jpg)`; }); };
        logs.forEach(e => { const m = /^\d{4}-\d{2}/.test(S(e.date)) ? S(e.date).slice(0, 7) : "undated"; if (!months.has(m)) months.set(m, []); months.get(m).push(e); });
        months.forEach((M, m) => { const T = [`# Notebook, ${m === "undated" ? "without a date" : new Date(m + "-15T12:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" })}`, ""]; let cur = "";
          M.forEach(e => { if (e.date !== cur) { cur = e.date; T.push(`## ${cur || "No date"}`, ""); } T.push(`**${LOGK[e.kind] || "Note"}**${e.pin ? " (pinned)" : ""}  `, S(e.text).trim(), ...pics(e, "").flatMap(p => ["", p]), obj(e.ref).title ? `\n*From: ${one(e.ref.title)}*` : null, ""); });
          file(k, "Notebook", m, put(`${d}/notebook/${m}.md`, md(T)), n(M.length, "entry", "entries")); });
        count(k, "entries", logs.length); count(k, "meetings", meets.length);
        meets.forEach(m => { const T = [`# ${one(m.title) || "Meeting"}`, "", `${S(m.date)}, ${(MEET[m.mtype] || "Meeting").toLowerCase()}${arr(m.people).length ? `. ${m.mtype === "seminar" ? "Speaker" : "People"}: ${m.people.join(", ")}` : ""}`, "", S(m.text), ...pics(m, "../notebook/").flatMap(p => ["", p]), "", m.decisions ? ["## Decisions", "", S(m.decisions), ""] : null, arr(m.actions).filter(ok).length ? ["## To do", "", ...arr(m.actions).filter(ok).map(act)] : null];
          file(k, "Meetings", `${S(m.date)} ${one(m.title)}`, put(`${d}/meetings/${slug(S(m.date) + "-" + S(m.title))}.md`, md(T))); arr(m.actions).filter(ok).filter(a => !a.done).forEach(a => page(k).open.push([S(a.due), act(a) + `. From ${one(m.title)}, ${S(m.date)}`])); });
      }
      for (const [k, I] of group(L("ideaboard.v1"), "ideas")) { const T = ["# Ideas", ""]; Object.keys(STAGE).forEach(s => { const G = I.filter(i => (STAGE[i.stage] ? i.stage : "spark") === s).sort((a, b) => S(a.title) < S(b.title) ? -1 : 1); if (G.length) T.push(`## ${STAGE[s]}`, "", ...G.map(i => `- **${one(i.title)}**${arr(i.tags).length ? " " + i.tags.map(t => "#" + S(t).replace(/^#/, "")).join(" ") : ""}${i.notes ? `\n  ${S(i.notes).trim().replace(/\n/g, "\n  ")}` : ""}`), ""); }); file(k, "Ideas, to-dos and deadlines", "Ideas", put(`${dir(k)}/ideas.md`, md(T)), n(I.length, "idea")); count(k, "ideas", I.length); }
      for (const [k, I] of group(L("deadlines.v1", "todos"), "todos")) {
        const from = a => a.from || obj(a.ref).title ? `. From: ${one(a.from || a.ref.title)}` : "", line = a => act(a) + from(a) + (a.notes ? `\n  ${S(a.notes).trim().replace(/\n/g, "\n  ")}` : ""), by = (a, b) => (S(a.due) || "9") < (S(b.due) || "9") ? -1 : (S(a.due) || "9") > (S(b.due) || "9") ? 1 : S(a.id) < S(b.id) ? -1 : 1, O = I.filter(a => !a.done).sort(by), X = I.filter(a => a.done).sort((a, b) => (+b.doneAt || 0) - (+a.doneAt || 0) || (S(a.id) < S(b.id) ? -1 : 1));
        file(k, "Ideas, to-dos and deadlines", "To do", put(`${dir(k)}/to-do.md`, md(["# To do", "", ...O.map(line), "", ...(X.length ? ["## Done", "", ...X.map(line)] : [])])), n(O.length, "open", "open")); O.forEach(a => page(k).open.push([S(a.due), act(a) + from(a)]));
      }
      for (const [k, I] of group(L("deadlines.v1", "items"), "deadlines")) { const T = ["# Deadlines", ""], line = i => `- [${i.done ? "x" : " "}] ${S(i.date)}${i.time ? " " + i.time : ""}: ${one(i.title)}${i.kind && i.kind !== "other" ? ` (${i.kind})` : ""}${i.url ? `, ${i.url}` : ""}${i.notes ? `\n  ${S(i.notes).trim().replace(/\n/g, "\n  ")}` : ""}`, O = I.filter(i => !i.done).sort((a, b) => S(a.date) < S(b.date) ? -1 : 1), X = I.filter(i => i.done).sort(byDate); if (O.length) T.push(...O.map(line), ""); if (X.length) T.push("## Done", "", ...X.map(line)); file(k, "Ideas, to-dos and deadlines", "Deadlines", put(`${dir(k)}/deadlines.md`, md(T)), n(O.length, "open", "open")); O.forEach(i => page(k).due.push([S(i.date), `- ${S(i.date)}: ${one(i.title)}`])); }
      const pr = obj(read("protocols.v1"));
      for (const [k, I] of group(arr(pr.protocols).filter(ok), "protocols")) I.sort((a, b) => S(a.id) < S(b.id) ? -1 : 1).forEach(p => { const T = [`# ${one(p.title)}`, "", S(p.desc), "", p.yield ? `Amounts for: ${p.yield}` : null, "", arr(p.reagents).filter(ok).length ? ["## Reagents", "", ...arr(p.reagents).filter(ok).map(r => `- ${one(r.name)}${r.amt != null && r.amt !== "" ? `: ${r.amt} ${S(r.unit)}` : ""}${r.note ? ` (${one(r.note)})` : ""}`), ""] : null, "## Steps", "", ...arr(p.steps).filter(ok).map((s, i) => `${i + 1}. ${s.warn ? "**Caution:** " : ""}${one(s.text)}${s.dur ? ` [${dur(s.dur)}]` : ""}`), "", p.source ? `Source: ${p.source}` : null, `Version ${p.v || 1}, ${day(p.updated || p.created)}`]; file(k, "Protocols", one(p.title), put(`${dir(k)}/protocols/${slug(p.title)}.md`, md(T))); count(k, "protocols", 1); });
      for (const [k, I] of group(arr(pr.runs).filter(r => ok(r) && r.ended), "pruns")) I.sort((a, b) => a.started - b.started).forEach(r => { const done = obj(r.done), T = [`# ${one(r.title)}, ${day(r.started)}`, "", `Version ${r.v || 1}${r.scale && r.scale !== 1 ? `, amounts times ${r.scale}` : ""}. From ${iso(r.started)} to ${iso(r.ended)}.`, "", r.outcome ? `Outcome: ${{ ok: "worked", partial: "partly worked", failed: "failed" }[r.outcome] || one(r.outcome)}` : null, "", S(r.notes), "", arr(r.reagents).filter(ok).length ? ["## Used", "", ...arr(r.reagents).filter(ok).map(x => `- ${one(x.name)}${x.amt != null && x.amt !== "" ? `: ${x.amt} ${S(x.unit)}` : ""}${x.lot ? `, lot ${x.lot}` : ""}`), ""] : null, arr(r.steps).length ? "## Steps" : null, "", ...arr(r.steps).filter(ok).map((s, i) => `${i + 1}. [${done[s.id] ? "x" : " "}] ${one(s.text)}${+done[s.id] ? ` (${iso(done[s.id]).slice(11, 16)} UTC)` : ""}`)]; file(k, "Protocols", `Run of ${day(r.started)}: ${one(r.title)}`, put(`${dir(k)}/protocols/runs/${slug(day(r.started) + "-" + S(r.title))}.md`, md(T))); });
      const pl = obj(read("pipelines.v1")), PKIND = { md: "Classical MD", qmmm: "QM/MM", qm: "QM and DFT", sampling: "Enhanced sampling", dock: "Docking and screening", setup: "Modelling and setup", analysis: "Analysis", other: "Other" };
      const hrs = h => { const m = Math.round((+h || 0) * 60); return !m ? "" : m < 60 ? `${m} min` : m <= 5760 ? (m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`) : `${Math.floor(m / 1440)} d`; };
      const PST = { todo: " ", queue: "queued", run: "running", done: "x", failed: "failed", skip: "skipped" };
      for (const [k, I] of group(arr(pl.pipelines).filter(ok), "pipelines")) I.sort((a, b) => S(a.id) < S(b.id) ? -1 : 1).forEach(p => {
        const St = arr(p.stages).filter(ok), tot = St.reduce((a, s) => a + (+s.time || 0), 0);
        const T = [`# ${one(p.title)}`, "", `${PKIND[S(p.kind)] || "Other"}, ${n(St.length, "stage")}${tot ? `, about ${hrs(tot)}` : ""}. Version ${p.v || 1}, ${day(p.updated || p.created)}.`, "", S(p.desc), "",
          p.env ? ["## Environment", "", "```bash", S(p.env).trim(), "```", ""] : null, p.inputs ? ["## Inputs", "", one(p.inputs), ""] : null, "## Stages", "",
          ...St.flatMap((s, i) => [`${i + 1}. ${one(s.text) || one(s.prog) || "Stage"}${s.prog || s.time ? ` (${[S(s.prog), hrs(s.time)].filter(Boolean).join(", ")})` : ""}`,
            ...(S(s.cmd).trim() ? ["", ...["```bash", S(s.cmd).trim(), "```"].map(x => "   " + x), ""] : [])]),
          "", p.source ? `Source: ${p.source}` : null];
        file(k, "Pipelines", one(p.title), put(`${dir(k)}/pipelines/${slug(p.title)}.md`, md(T))); count(k, "pipelines", 1);
      });
      for (const [k, I] of group(arr(pl.runs).filter(r => ok(r) && r.ended), "pipeRuns")) I.sort((a, b) => a.started - b.started).forEach(r => {
        const st = obj(r.st), St = arr(r.stages).filter(ok);
        const T = [`# ${one(r.name)}, ${day(r.started)}`, "", `Pipeline ${one(r.title)}, version ${r.v || 1}. From ${iso(r.started)} to ${iso(r.ended)}.`, "",
          r.outcome ? `Outcome: ${{ ok: "worked", partial: "partly worked", failed: "failed" }[r.outcome] || one(r.outcome)}` : null, r.dir ? `Where: ${one(r.dir)}` : null, "", S(r.notes), "",
          St.length ? "## Stages" : null, "", ...St.map((s, i) => { const x = obj(st[s.id]), w = PST[S(x.s)] || " ";
            return `${i + 1}. [${w === "x" || w === " " ? w : " "}] ${one(s.text) || one(s.prog) || "Stage"}${w !== "x" && w !== " " ? ` — ${w}` : ""}${x.note ? `\n   ${one(x.note)}` : ""}`; })];
        file(k, "Pipelines", `Run of ${day(r.started)}: ${one(r.name)}`, put(`${dir(k)}/pipelines/runs/${slug(day(r.started) + "-" + S(r.name))}.md`, md(T)));
      });
    }

    if (on("papers")) {
      const pl = obj(read("paperlib.v1")), C = new Map(arr(pl.collections).filter(ok).map(c => [c.id, S(c.name)])), used = new Set(), safe = s => one(s).replace(/[{}]/g, "");
      for (const [k, I] of group(arr(pl.papers).filter(ok), "papers")) {
        I.sort((a, b) => S(b.year).localeCompare(S(a.year)) || S(a.title).localeCompare(S(b.title)) || (S(a.id) < S(b.id) ? -1 : 1)); used.clear();
        const key = p => { const b = (S(p.authors).split(";")[0].split(",")[0].normalize("NFD").replace(/[^A-Za-z]/g, "") || "ref") + S(p.year); let q = b, i = 1; while (used.has(q)) q = b + String.fromCharCode(96 + i++); used.add(q); return q; };
        const bib = I.map(p => { const f = [["title", safe(p.title)], ["author", S(p.authors).split(";").map(s => safe(s)).filter(Boolean).join(" and ")], ["journal", safe(p.venue)], ["year", safe(p.year)], ["volume", safe(p.volume)], ["pages", safe(p.pages)], ["doi", safe(p.doi)], ["url", p.doi ? "" : safe(p.url)], ["keywords", arr(p.tags).map(safe).join(", ")]].filter(x => x[1]); return `@article{${key(p)},\n${f.map(([a, b]) => `  ${a} = {${b}}`).join(",\n")}\n}`; }).join("\n\n") + "\n";
        const T = ["# Papers", ""]; let last = null; [...I].sort((a, b) => S(C.get(a.coll)).localeCompare(S(C.get(b.coll)))).forEach(p => { const c = C.get(p.coll) || ""; if (c !== last && (c || last !== null)) T.push("", `## ${c || "Unsorted"}`, ""); last = c; T.push(`- ${p.star ? "★ " : ""}${one(p.authors) || "Unknown"} (${S(p.year) || "n.d."}). ${one(p.title)}.${p.venue ? ` *${one(p.venue)}*.` : ""}${p.doi ? ` https://doi.org/${p.doi}` : p.url ? ` ${p.url}` : ""}${p.notes ? `\n  ${S(p.notes).trim().replace(/\n/g, "\n  ")}` : ""}`); });
        const d = dir(k); file(k, "Papers", "List with your notes", put(`${d}/papers/README.md`, md(T)), n(I.length, "paper")); file(k, "Papers", "BibTeX", put(`${d}/papers/papers.bib`, bib)); count(k, "papers", I.length);
      }
    }

    if (on("scripts")) {
      const SW = { gaussian: "Gaussian", orca: "ORCA", cp2k: "CP2K", gromacs: "GROMACS", amber: "AMBER" };
      for (const [k, I] of group(L("jobscripts.v1", "items"), "scripts")) I.sort((a, b) => (a.added || 0) - (b.added || 0)).forEach(x => { const s = obj(x.set); file(k, "Scripts", one(x.name), put(`${dir(k)}/scripts/${slug(x.name)}.${s.sched === "pbs" ? "pbs" : "slurm"}.sh`, S(x.text).replace(/\r\n?/g, "\n")), [SW[s.sw], one(x.notes)].filter(Boolean).join(". ")); count(k, "job scripts", 1); });
      for (const [k, I] of group(L("cmdvault.v1", "cmds"), "cmds")) { const T = ["# Commands", ""]; let tool = null; I.sort((a, b) => S(a.tool).localeCompare(S(b.tool)) || S(a.title).localeCompare(S(b.title))).forEach(c => { if (S(c.tool) !== tool) { tool = S(c.tool); T.push(`## ${tool || "Other"}`, ""); } T.push(`**${one(c.title)}**`, "", "```bash", S(c.cmd).trim(), "```", c.notes ? ["", S(c.notes).trim()] : null, ""); }); file(k, "Scripts", "Commands", put(`${dir(k)}/scripts/commands.md`, md(T)), n(I.length, "command")); count(k, "commands", I.length); }
    }

    if (on("structures") && window.SuiteStructures) {
      const SS = window.SuiteStructures, lib = SS.lib(), ext = f => ({ pdb: "pdb", gro: "gro", cif: "cif", mmcif: "cif", xyz: "xyz", sdf: "sdf", mol: "sdf", mol2: "mol2", pqr: "pqr" })[f] || "pdb";
      for (const [k, I] of group(lib.items, "structures")) {
        const d = dir(k), rows = []; I.sort((a, b) => (a.added || 0) - (b.added || 0)).forEach(x => { const name = slug(S(x.name).replace(/\.(pdb|gro|cif|xyz|sdf|mol2|pqr|ent)$/i, "")) + "." + ext(x.fmt), large = (x.size || 0) > BIG, p = large ? "" : put(`${d}/structures/${name}`, { sig: x.id, make: () => SS.text(x.id) });
          rows.push(`| ${p ? link(p.split("/").pop(), p.split("/").pop()) : cell(x.name) + " (over 10 MB, not copied)"} | ${x.atoms ? big(x.atoms) : ""} | ${cell(arr(x.ligs).join(", "))} | ${cell(x.notes)} |`); if (p) at.set(x.id, p); });
        file(k, "Structures", "Structures", put(`${d}/structures/README.md`, md(["# Structures", "", "| File | Atoms | Ligands | Notes |", "|---|---|---|---|", ...rows])), n(I.length, "structure")); count(k, "structures", I.length);
      }
      for (const [k, I] of group(lib.preps, "preps")) I.sort((a, b) => (a.added || 0) - (b.added || 0)).forEach(x => {
        /* the folder of one preparation: the structure, what is in the region, and the input of every program */
        let d = `${dir(k)}/qmmm/${slug(x.name)}`, i = 2; while ([...out.keys()].some(p => p.startsWith(d.toLowerCase() + "/"))) d = `${dir(k)}/qmmm/${slug(x.name)}-${i++}`;
        const s = obj(x.sum), sig = fnv(JSON.stringify([V, x.sid, x.name, x.notes, x.region, x.opts])); let made = null; const all = () => made = made || inputs(x), names = ["README.md", "structure.pdb", "cp2k_qmmm.inc", "qmmm.mdp", "qmmm.ndx", "amber_qmmm.in", "orca_qmmm.inp", "gaussian_oniom.gjf", "selections.txt", "qm_region.xyz", "cuts.csv"];
        names.forEach(f => put(`${d}/${f}`, { sig, make: async () => (await all())[f] || null })); file(k, "QM/MM", one(x.name), `${d}/README.md`, [s.qm ? n(s.qm, "QM atom") : "", s.qm ? `charge ${s.q > 0 ? "+" : ""}${s.q || 0}` : ""].filter(Boolean).join(", ")); count(k, "QM/MM preparations", 1);
      });
    }

    if (on("data")) {
      const hp = obj(read("hpctracker.v1"));
      for (const [k, I] of group(arr(hp.jobs).filter(ok), "jobs")) { I.sort((a, b) => (a.submitted || a.added || 0) - (b.submitted || b.added || 0) || (S(a.id) < S(b.id) ? -1 : 1)); file(k, "Calculations", "Calculations", put(`${dir(k)}/calculations/calculations.csv`, csv(["name", "job_id", "status", "project", "hpc_project", "cluster", "software", "type", "segment", "nodes", "cores", "gpus", "submitted", "started", "ended", "walltime_h", "done", "target", "unit", "path", "notes"], I.map(j => [j.name, j.jobid, j.status, j.proj, j.hpc, j.cluster, j.soft, j.type, j.seg, j.nodes, j.cores, j.gpus, iso(j.submitted), iso(j.start), iso(j.end), j.wall, j.done, j.target, j.unit, j.path, j.notes]))), n(I.length, "calculation")); count(k, "calculations", I.length); }
      for (const [k, I] of group(L("benchlog.v1", "runs"), "runs")) { I.sort((a, b) => S(a.cluster).localeCompare(S(b.cluster)) || S(a.part).localeCompare(S(b.part)) || S(a.soft).localeCompare(S(b.soft)) || (a.atoms || 0) - (b.atoms || 0) || (a.nodes || 0) - (b.nodes || 0) || (b.perf || 0) - (a.perf || 0) || (S(a.id) < S(b.id) ? -1 : 1)); file(k, "Calculations", "Benchmarks", put(`${dir(k)}/calculations/benchmarks.csv`, csv(["system", "atoms", "qm_atoms", "timestep_fs", "software", "version", "cluster", "partition", "nodes", "cores", "gpus", "mpi_ranks", "omp_threads", "ns_per_day", "steps_per_day", "date", "flags", "project", "path", "notes"], I.map(r => [r.sys, r.atoms, r.qm, r.dt, r.soft, r.ver, r.cluster, r.part, r.nodes, r.cores, r.gpus, r.ranks, r.omp, r.unit === "steps" ? "" : r.perf, r.unit === "steps" ? r.perf : "", r.date, r.flags, r.proj, r.path, r.notes]))), n(I.length, "run")); count(k, "benchmarks", I.length); }
      for (const [k, I] of group(L("assays.v1", "assays"), "assays")) I.sort((a, b) => (a.created || 0) - (b.created || 0)).forEach(a => { const d = dir(k), reps = Math.max(1, Math.min(24, Math.round(+a.reps) || 1)), off = new Set(arr(a.off)), base = `${d}/assays/${slug(a.title || "Assay")}`, f = obj(a.fit), xs = arr(a.rows).filter(Array.isArray), c = put(base + ".csv", csv([`x (${S(a.xu)})`, ...Array.from({ length: reps }, (_, i) => `y${i + 1} (${S(a.yu)})`), "used"], xs.map((r, i) => [...Array.from({ length: reps + 1 }, (_, j) => r[j] ?? ""), off.has(i) ? "no" : "yes"])));
        file(k, "Assays", one(a.title) || "Assay", put(base + ".md", md([`# ${one(a.title) || "Assay"}`, "", `Model: ${(MODEL[a.model] || [S(a.model)])[0]}. Data: ${link(c.split("/").pop(), c.split("/").pop())}.`, "", arr(f.p).length ? ["Fit: " + arr(f.p).map((v, i) => `${(MODEL[a.model] || [])[i + 1] || "p" + (i + 1)} = ${v}${arr(f.se)[i] != null ? ` ± ${arr(f.se)[i]}` : ""}`).join(", ") + (f.r2 != null ? `. R² = ${f.r2}` : "") + ".", ""] : null, S(a.notes)]))); count(k, "assays", 1); });
      const mi = obj(read("mech.index")); for (const [k, I] of group(Object.entries(mi).filter(x => ok(x[1])).map(([id, v]) => ({ id, name: S(v.name) || "Scheme", proj: "" })), "schemes")) I.sort((a, b) => S(a.id) < S(b.id) ? -1 : 1).forEach(x => { const svg = read("mech.svg_" + x.id); if (typeof svg === "string" && svg) { file(k, "Schemes", one(x.name), put(`${dir(k)}/schemes/${slug(x.name)}.svg`, svg)); count(k, "schemes", 1); } });
    }

    if (on("lab")) {
      const iv = obj(read("inventory.v1")), B = new Map(arr(iv.boxes).filter(ok).map(b => [b.id, S(b.name)])), I = arr(iv.items).filter(x => ok(x) && !x.archived);
      if (I.length) { I.sort((a, b) => S(a.name).localeCompare(S(b.name)) || (S(a.id) < S(b.id) ? -1 : 1)); file("", "Lab", "Inventory", put("General/inventory.csv", csv(["name", "kind", "cas", "formula", "supplier", "catalog", "lot", "quantity", "unit", "reorder_below", "concentration", "temperature", "location", "box", "position", "received", "opened", "expires", "ghs", "owner", "project", "notes"], I.map(x => [x.name, x.kind, x.cas, x.formula, x.sup, x.cat, x.lot, x.qty, x.unit, x.min, x.conc, x.temp, x.loc, B.get(x.box), x.pos, x.recv, x.opened, x.exp, arr(x.haz).join(" "), x.owner, x.proj, x.notes]))), n(I.length, "item")); count("", "things in the inventory", I.length); }
    }

    /* ---------------------------------------------------------------- the pages that explain it: one for each project, and the list of all */
    const sum = b => Object.entries(b.n).map(([w, m]) => m === 1 ? "1 " + w.replace(/^things/, "thing").replace(/entries$/, "entry").replace(/ies$/, "y").replace(/analyses$/, "analysis").replace(/s$/, "") : `${m} ${w}`).join(", ");
    const where = (x, kind) => at.get(x.id) || "", shown = [];
    for (const [k, b] of [...box].sort((a, c) => a[0] < c[0] ? -1 : 1)) {
      if (!b.files.length && !b.also.length) continue; const d = dir(k), p = W.P.get(k), rel = q => q.startsWith(d + "/") ? q.slice(d.length + 1) : "../".repeat(d.split("/").length) + q, T = [`# ${k ? one(p.name) : "General"}`, "", k ? (p.kw.length ? `Keywords: ${p.kw.join(", ")}` : null) : "What is in no project.", ""];
      if (b.open.length) T.push("## To do", "", ...b.open.sort((x, y) => (x[0] || "9") < (y[0] || "9") ? -1 : 1).map(x => x[1]), ""); if (b.due.length) T.push("## Deadlines", "", ...b.due.sort((x, y) => x[0] < y[0] ? -1 : 1).map(x => x[1]), "");
      const secs = new Map(); b.files.forEach(f => { if (!secs.has(f[0])) secs.set(f[0], []); secs.get(f[0]).push(f); }); secs.forEach((F, s) => T.push(`## ${s}`, "", ...F.map(f => `- ${link(f[1], rel(f[2]))}${f[3] ? `: ${f[3]}` : ""}`), ""));
      if (b.also.length) T.push("## Also part of it", "", ...b.also.map(([x, kind, home]) => { const w = where(x, kind), h = home ? W.P.get(home).name : ""; return `- ${w ? link(one(x.title || x.name || x.sys || x.text).slice(0, 90), rel(w)) : one(x.title || x.name || x.sys || x.text).slice(0, 90)}${h ? `, in ${h}` : ""}`; }).sort(), "");
      put(`${d}/README.md`, md(T)); shown.push([k, d, sum(b)]);
    }
    const pr = shown.filter(x => x[0]); if (pr.length) put("Projects/README.md", md(["# Projects", "", "| Project | What is in it |", "|---|---|", ...pr.sort((a, b) => W.P.get(a[0]).name.localeCompare(W.P.get(b[0]).name)).map(([k, d, s]) => `| ${link(W.P.get(k).name.replace(/\|/g, "\\|"), d.slice(9) + "/README.md")} | ${s} |`), "", box.has("") && box.get("").files.length ? "What is in no project is in [General](../General/README.md)." : null, "", "SciAscent writes these folders from what is in the app, and brings them up to date by itself. If you change a file here, the app leaves it as you made it; what you change does not go back into the app."]));
    return [...out.values()].map(f => f.sig ? { ...f, sig: V + "." + f.sig } : f);
  }

  /* ---------------------------------------------------------------- the files of one QM/MM preparation */
  async function inputs(x) {
    const text = await window.SuiteStructures.text(x.sid); if (!text) return {}; const out = {}; if (text.length <= BIG) out["structure.pdb"] = text;
    const S_ = QMCore(text), O = { numbering: "order", q: "", m: "", tot: "", pad: "5", ecoupl: "GAUSS", alpha: "geom", gmx: "PBE", theory: "DFTB3", qmcut: "10", orca: "PBE0 D4 def2-SVP", move: "12", method: "B3LYP/6-31G(d):UFF", route: "opt nosymm geom=connectivity", nproc: "16", mem: "32GB", chk: "qmmm.chk", link: "H-HC", conn: true, ...obj(x.opts), name: "structure.pdb" };
    S_.setRegion(x.region); S_.update(); if (!S_.qm.size) return out; const cut = r => S_.what(r).replace(/^[A-Z](?![-=])/, c => c.toLowerCase()), lab = i => `${S_.residues[S_.atoms[i].res].label} ${S_.atoms[i].name}`, I = S_.issues(O).filter(i => i.sev !== "info");
    for (const k of S_.kinds) for (const f of S_.files(k, O)) if (f.text.length <= BIG) out[f.name] = f.text;
    out["README.md"] = md([`# ${one(x.name)}`, "", S(x.notes), "", `${S_.qm.size} QM atoms, ${n(S_.links.length, "bond")} cut, charge ${S_.q(O)}, multiplicity ${S_.mult(O)}, ${S_.electrons(O)} electrons. Made from ${one(x.file) || "a structure"} (${big(S_.atoms.length)} atoms${out["structure.pdb"] ? ", `structure.pdb`" : ""}).`, "", "| Residue | In QM | Atoms |", "|---|---|---|", ...[...S_.sel].sort((a, b) => a[0] - b[0]).map(([r, e]) => `| ${cell(S_.residues[r].label)} | ${cell(cut(r))} | ${S_.atomsFor(r, e).length} |`), "",
      S_.links.length ? ["## Bonds that are cut", "", "| QM atom | MM atom | Length (Å) | |", "|---|---|---|---|", ...S_.links.map(l => `| ${cell(lab(l.q))} | ${cell(lab(l.m))} | ${l.d.toFixed(2)} | ${cell(l.msg)} |`), ""] : null, I.length ? ["## To check", "", ...I.map(i => `- ${i.text}`), ""] : null,
      "## Files", "", "| Program | File |", "|---|---|", "| CP2K | `cp2k_qmmm.inc`: the &QMMM section |", "| GROMACS with CP2K | `qmmm.mdp` and `qmmm.ndx` |", "| Amber (sander) | `amber_qmmm.in` |", "| ORCA | `orca_qmmm.inp` |", out["gaussian_oniom.gjf"] ? "| Gaussian ONIOM | `gaussian_oniom.gjf` |" : null, "| VMD, PyMOL | `selections.txt` |", "", O.numbering === "serial" ? "Atoms are numbered by the serial numbers of the PDB file." : "Atoms are numbered in the order of the file: the topology has to have the same order."]);
    return out;
  }

  window.SuiteWork = { KINDS, build, folder, slug };
/* qmcore.js: what the QM/MM builder knows about chemistry (put in by build.py). No page and no drawing here, so it can be tested
   on its own (tests/test_qmmm.py).

   QMCore(text)  reads a PDB file and gives back S:
     S.atoms, S.residues, S.adj          atoms in the order of the file, {i, serial, name, resn, chain, x, y, z, el, res}
     S.sel                               Map: residue -> {mode: side | sideca | full | custom, custom: Set of atoms}
     S.own                               Map: residue -> a charge somebody gave it by hand
     S.update()                          works out S.qm, S.links (each with its verdict and its hydrogen), S.charge {q, notes}
     S.issues(O)                         what to look at before running it, each with ways to put it right
     S.parts(residue)                    an amino acid is four parts: sc side chain, ca Cα with its H, nh N-H, co C=O. How much of each is in
     S.put(residue, ["nh","ca","co"])    exactly these parts of it, and nothing else of it
     S.tidy(residue)                     takes in what is missing of the peptide groups at its ends, so that the cuts are between carbons
     S.region() / S.setRegion(list)      the region as plain data, to keep and to undo
   O, the options, are plain values: {numbering, q, m, tot, method, route, nproc, mem, chk, move, link, conn, ecoupl, pad, alpha, ...}
   S.files(kind, O)                      [{name, text}] for cp2k, gromacs, amber, orca, oniom, select, xyz, cuts */
const QMCore=(()=>{
  const Z={H:1,He:2,Li:3,Be:4,B:5,C:6,N:7,O:8,F:9,Ne:10,Na:11,Mg:12,Al:13,Si:14,P:15,S:16,Cl:17,Ar:18,K:19,Ca:20,V:23,Cr:24,Mn:25,Fe:26,Co:27,Ni:28,Cu:29,Zn:30,Ga:31,Se:34,Br:35,Rb:37,Sr:38,Mo:42,Pd:46,Ag:47,Cd:48,I:53,Cs:55,Ba:56,W:74,Pt:78,Au:79,Hg:80};
  const COV={H:.31,B:.84,C:.76,N:.71,O:.66,F:.57,Si:1.11,P:1.07,S:1.05,Cl:1.02,Se:1.20,Br:1.20,I:1.39};
  const METALS=new Set("Li Na K Rb Cs Mg Ca Sr Ba Al Ga V Cr Mn Fe Co Ni Cu Zn Mo Pd Ag Cd W Pt Au Hg".split(" ")), TMETALS=new Set("V Cr Mn Fe Co Ni Cu Mo Pd Ag W Pt Au".split(" "));
  const TWO=new Set("CL BR ZN MG FE MN CU CO NI NA CA LI CD HG SE MO CR SR BA AL GA PT PD AG AU RB CS SI".split(" "));
  const ION_Q={Li:1,Na:1,K:1,Rb:1,Cs:1,Mg:2,Ca:2,Sr:2,Ba:2,Mn:2,Fe:2,Co:2,Ni:2,Cu:2,Zn:2,Cd:2,Hg:2,F:-1,Cl:-1,Br:-1,I:-1};
  const WATER=new Set("HOH WAT SOL TIP3 TIP4 TIP5 TP3 T3P T4P SPC H2O DOD OPC".split(" ")), CAPS=new Set("ACE NME NHE NH2 NMA".split(" "));
  const AA=new Set("ALA ARG ASN ASP CYS GLN GLU GLY HIS ILE LEU LYS MET PHE PRO SER THR TRP TYR VAL HID HIE HIP CYX CYM ASH GLH LYN".split(" "));
  const HCAP={C:1.09,N:1.01,O:.96,S:1.34,P:1.42};
  /* backbone atom names, including the terminal names written by Amber (OXT), CHARMM (OT1/OT2, HT1-3)
     and GROMACS force fields (OC1/OC2, or O1/O2 in older OPLS-AA files) */
  const BB_SIDECA=new Set("N H HN H1 H2 H3 HT1 HT2 HT3 C O OXT OT1 OT2 OC1 OC2 O1 O2".split(" ")), CTERM_O=["OXT","OT2","OC2","O2"];
  /* single-atom ion residues as named by Amber, CHARMM and GROMACS; used when a file has no element column */
  const ION_RES={NA:"Na","NA+":"Na",SOD:"Na",K:"K","K+":"K",POT:"K",LI:"Li","LI+":"Li",RB:"Rb",CS:"Cs","CS+":"Cs",CES:"Cs",CL:"Cl","CL-":"Cl",CLA:"Cl",BR:"Br","BR-":"Br",IOD:"I","I-":"I",F:"F","F-":"F",
    MG:"Mg","MG2+":"Mg",MG2:"Mg",CA:"Ca","CA2+":"Ca",CAL:"Ca",CA2:"Ca",ZN:"Zn","ZN2+":"Zn",ZN2:"Zn",ZIN:"Zn",MN:"Mn","MN2+":"Mn",FE:"Fe","FE2+":"Fe","FE3+":"Fe",FE2:"Fe",CU:"Cu","CU1+":"Cu","CU2+":"Cu",CO:"Co","CO2+":"Co",NI:"Ni","NI2+":"Ni",CD:"Cd","CD2+":"Cd",HG:"Hg","HG2+":"Hg",SR:"Sr",BA:"Ba"};
  const cap=s=>s?s[0].toUpperCase()+s.slice(1).toLowerCase():s, fmtQ=q=>(q>0?"+":"")+q, dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
  const normEl=s=>{s=(s||"").replace(/[^A-Za-z]/g,""); if(!s) return ""; const e=cap(s); return e in Z?e:""};
  function guessEl(raw,resn,het){
    const L=raw.replace(/[^A-Za-z]/g,"").toUpperCase(); if(!L) return "X";
    /* ions written as ATOM records without an element column (common in GROMACS output): a Na+ called NA in residue NA+ is not a nitrogen, nor a Cl- a carbon */
    const R=resn.toUpperCase(), ion=ION_RES[R]; if(ion&&(L===R.replace(/[^A-Z]/g,"")||L===ion.toUpperCase())) return ion;
    const two=L.slice(0,2); if(het&&TWO.has(two)&&(R===two||R.startsWith(two)||(raw[0]!==" "&&!/\d/.test(raw[0])&&L.length<=2))) return cap(two);
    return L[0] in Z?L[0]:"X";
  }
  function parse(text){
    const atoms=[], residues=[]; let prev=null, res=null, dropped=0;
    for(const line of text.split(/\r?\n/)){
      const rec=line.slice(0,6); if(rec.startsWith("ENDMDL")||(rec.startsWith("MODEL")&&atoms.length)){if(atoms.length) break; continue}
      if((rec!=="ATOM  "&&rec!=="HETATM")||line.length<54) continue;
      const x=parseFloat(line.substring(30,38)), y=parseFloat(line.substring(38,46)), z=parseFloat(line.substring(46,54)); if(!isFinite(x)||!isFinite(y)||!isFinite(z)) continue;
      const alt=line[16]||" ", raw=line.substring(12,16), name=raw.trim(), resn=line.substring(17,21).trim(), col=(line[21]||" ").trim(), seg=line.length>=76?line.substring(72,76).trim():"", resi=line.substring(22,26).trim(), icode=(line[26]||" ").trim();
      const key=[col,seg,resi,icode,resn].join("|");
      if(key!==prev){res={id:residues.length,resn,chain:col||seg,resi:parseInt(resi,10),resiStr:resi,icode,atoms:[],byName:new Map(),het:rec==="HETATM"}; residues.push(res); prev=key}
      if(alt!==" "&&res.byName.has(name.toUpperCase())){dropped++; continue}
      const het=rec==="HETATM", el=normEl(line.length>=78?line.substring(76,78):"")||guessEl(raw,resn,het), serial=parseInt(line.substring(6,11),10);
      const a={i:atoms.length,serial:isFinite(serial)?serial:atoms.length+1,name,resn,chain:res.chain,x,y,z,el,het,res:res.id,line}; atoms.push(a); res.atoms.push(a.i); if(!res.byName.has(name.toUpperCase())) res.byName.set(name.toUpperCase(),a.i);
    }
    for(const r of residues){
      const n=r.byName, e=atoms[r.atoms[0]]?atoms[r.atoms[0]].el:""; r.isAA=n.has("N")&&n.has("CA")&&n.has("C"); r.isWater=WATER.has(r.resn.toUpperCase())&&r.atoms.length<=5; r.isIon=r.atoms.length===1&&(METALS.has(e)||e in ION_Q);
      r.isNuc=!r.isAA&&(n.has("C1'")&&n.has("C4'")||n.has("C1*")&&n.has("C4*")); r.isCap=CAPS.has(r.resn.toUpperCase()); r.hasH=r.atoms.some(i=>atoms[i].el==="H"); r.label=r.resn+" "+(isFinite(r.resi)?r.resi:r.resiStr)+r.icode+(r.chain?" "+r.chain:"");
      r.kind=r.isWater?"water":r.isIon?"ion":r.isAA||r.isCap?"protein":r.isNuc?"nucleic":"ligand";
    }
    return {atoms,residues,dropped};
  }
  const CELL=2.6, gkey=(i,j,k)=>((i+4096)*8192+(j+4096))*8192+(k+4096);

  function open(text){
    const P=parse(text); if(!P.atoms.length) throw new Error("There are no ATOM or HETATM lines in it");
    const S={atoms:P.atoms,residues:P.residues,dropped:P.dropped,sel:new Map(),own:new Map(),qm:new Set(),links:[],charge:{q:0,notes:[]}}, A=S.atoms, R=S.residues, grid=new Map();
    for(const a of A){const k=gkey(Math.floor(a.x/CELL),Math.floor(a.y/CELL),Math.floor(a.z/CELL)); const L=grid.get(k); if(L) L.push(a.i); else grid.set(k,[a.i])}
    function within(p,r,cb){const n=Math.ceil(r/CELL), r2=r*r, x=Math.floor(p.x/CELL), y=Math.floor(p.y/CELL), z=Math.floor(p.z/CELL);
      for(let i=-n;i<=n;i++) for(let j=-n;j<=n;j++) for(let k=-n;k<=n;k++){const L=grid.get(gkey(x+i,y+j,z+k)); if(L) for(const q of L){const b=A[q], d=(b.x-p.x)**2+(b.y-p.y)**2+(b.z-p.z)**2; if(d<=r2) cb(q,d)}}}
    S.adj=A.map(()=>[]);
    for(const a of A){if(METALS.has(a.el)) continue; const ra=COV[a.el]??.8; within(a,2.6,(j,d2)=>{if(j<=a.i) return; const b=A[j]; if(METALS.has(b.el)||(a.el==="H"&&b.el==="H")) return; const cut=ra+(COV[b.el]??.8)+.4; if(d2>.16&&d2<cut*cut){S.adj[a.i].push(j);S.adj[j].push(a.i)}})}
    S.noH=!A.some(a=>a.el==="H");

    /* ---------------------------------------------------------------- the region */
    /* an amino acid in four parts. A hydrogen goes with the atom that carries it; a C-terminus goes with its C=O */
    const PARTS=["sc","ca","nh","co"], split4=r=>{
      if(!r.isAA) return null; if(r.four) return r.four; const P={sc:[],ca:[],nh:[],co:[]}, c=r.byName.get("C");
      const of=i=>{const n=A[i].name.toUpperCase(); if(A[i].el==="H"){const h=S.adj[i].find(j=>A[j].res===r.id&&A[j].el!=="H"); return h!=null?of(h):BB_SIDECA.has(n)?"nh":/^HA\d?$/.test(n)?"ca":"sc"} return i===r.byName.get("N")?"nh":i===r.byName.get("CA")?"ca":i===c||BB_SIDECA.has(n)&&S.adj[i].includes(c)?"co":"sc"};
      r.atoms.forEach(i=>P[of(i)].push(i)); return r.four=P};
    const atomsFor=S.atomsFor=(rid,e)=>{const r=R[rid]; if(e.mode==="custom") return [...e.custom]; const P=split4(r); if(!P||e.mode==="full") return r.atoms.slice(); const I=new Set(e.mode==="side"&&r.byName.has("CB")?P.sc:[...P.sc,...P.ca]); return r.atoms.filter(i=>I.has(i))};
    S.partOf=i=>{const P=split4(R[A[i].res]); return P?PARTS.find(k=>P[k].includes(i)):""};
    /* {sc: {atoms, on}, ...}: on is 0, 1 (some of it) or 2 (all of it); a part that the residue has not got is left out */
    S.parts=rid=>{const P=split4(R[rid]); if(!P) return null; const e=S.sel.get(rid), have=new Set(e?atomsFor(rid,e):[]), out={}; for(const k of PARTS) if(P[k].length){const n=P[k].filter(i=>have.has(i)).length; out[k]={atoms:P[k],on:n===0?0:n===P[k].length?2:1}} return out};
    S.how=rid=>{const P=S.parts(rid); if(!P||Object.values(P).some(x=>x.on===1)) return ""; return PARTS.filter(k=>P[k]&&P[k].on).join("+")};
    /* in words, for the lists: Side chain, Backbone, N-H and Cα, Whole ... */
    S.what=rid=>{const e=S.sel.get(rid), P=S.parts(rid); if(!e) return "In MM"; if(!P) return e.mode==="custom"?"Chosen atoms":"Whole"; if(PARTS.every(k=>!P[k]||P[k].on===2)) return "Whole"; if(PARTS.some(k=>P[k]&&P[k].on===1)) return "Chosen atoms";
      const h=PARTS.filter(k=>P[k]&&P[k].on), s=h.join("+"); return {"sc":"Side chain","sc+ca":"Side chain, Cα","ca+nh+co":"Backbone","ca+nh":"N-H, Cα","sc+ca+nh":"All but C=O","sc+ca+co":"All but N-H"}[s]||h.map(k=>({sc:"side chain",ca:"Cα",nh:"N-H",co:"C=O"})[k]).join(", ").replace(/^s/,"S")};
    S.add=(rid,mode)=>{if(S.sel.has(rid)) return false; S.sel.set(rid,{mode:R[rid].isAA?mode||"side":"full",custom:null}); return true};
    S.drop=rid=>{brought.delete(rid); return S.sel.delete(rid)};
    S.mode=(rid,mode)=>{if(!R[rid].isAA) mode="full"; brought.delete(rid); S.sel.set(rid,{mode,custom:null})};
    /* pieces of neighbours that are only there to finish a peptide group: residue -> the one they came with. They leave with it */
    const brought=S.brought=new Map(), has=i=>{const e=S.sel.get(A[i].res); return !!e&&(e.mode==="custom"?e.custom.has(i):atomsFor(A[i].res,e).includes(i))};
    /* a list that says the same as one of the ways to cut is that way */
    const named=rid=>{const e=S.sel.get(rid), r=R[rid]; if(!e||e.mode!=="custom") return; if(!e.custom.size){S.sel.delete(rid);return} for(const m of r.isAA?["side","sideca","full"]:["full"]){const L=atomsFor(rid,{mode:m}); if(L.length===e.custom.size&&L.every(q=>e.custom.has(q))){S.sel.set(rid,{mode:m,custom:null});return}}};
    S.put=(rid,which)=>{const P=split4(R[rid]); if(!P){S.mode(rid,"full");return} let I=PARTS.filter(k=>which.includes(k)).flatMap(k=>P[k]); if(!I.length&&which.includes("sc")) I=P.ca.slice(); /* glycine has no side chain: its Cα */ brought.delete(rid); if(!I.length){S.sel.delete(rid);return} S.sel.set(rid,{mode:"custom",custom:new Set(I)}); named(rid)};
    S.part=(rid,k,on)=>{const P=split4(R[rid]); if(!P||!P[k]) return; S.set(P[k],on)};
    /* what came with a residue goes: all of it (free), or what no longer holds on to anything (loose, before every count) */
    S.free=rid=>{for(const [k,by] of [...brought]) if(by===rid) S.drop(k)};
    const loose=()=>{for(let go=true;go;){go=false; for(const k of [...brought.keys()]){const e=S.sel.get(k); if(!e){brought.delete(k);continue} if(!atomsFor(k,e).some(i=>S.adj[i].some(j=>A[j].res!==k&&has(j)))){S.drop(k);go=true}}}};
    S.tidy=rid=>{
      if(!R[rid].isAA||!S.sel.has(rid)) return 0; const watch=new Set([rid]), tried=new Set(), was=new Set(S.sel.keys()); let n=0;
      for(let k=0;k<24;k++){
        S.update(); const l=S.links.find(l=>!tried.has(l.m)&&watch.has(A[l.q].res)&&R[A[l.m].res].isAA&&(l.kind==="shared"||l.kind==="hydrogen"||l.sev!=="ok"&&(["N","C","CA"].includes(A[l.m].name)||A[l.q].name==="N"&&A[l.q].res===A[l.m].res))); if(!l) break;
        tried.add(l.m); const at=A[l.m].res, P=split4(R[at]), part=PARTS.find(x=>P[x].includes(l.m)); set(l.kind==="hydrogen"?[l.m]:P[part],true); n++; watch.add(at); if(!was.has(at)) brought.set(at,rid);
      }
      S.update(); return n};
    /* single atoms in or out: the residue then keeps a list of its own */
    const set=(I,on)=>{const seen=new Set(); for(const i of I){const rid=A[i].res; let e=S.sel.get(rid); if(!e&&!on) continue; if(!e) e={mode:"custom",custom:new Set()}; else if(e.mode!=="custom") e={mode:"custom",custom:new Set(atomsFor(rid,e))}; S.sel.set(rid,e); if(on) e.custom.add(i); else e.custom.delete(i); if(!e.custom.size) S.sel.delete(rid); seen.add(rid)} seen.forEach(named)};
    S.set=(I,on)=>{I.forEach(i=>brought.delete(A[i].res)); set(I,on)};
    S.region=()=>[...S.sel].sort((a,b)=>a[0]-b[0]).map(([i,e])=>({i,id:R[i].label,mode:e.mode,...(e.mode==="custom"?{atoms:[...e.custom].sort((a,b)=>a-b).map(q=>q-R[i].atoms[0])}:{}),...(S.own.has(i)?{q:S.own.get(i)}:{}),...(brought.has(i)?{by:brought.get(i)}:{})})).concat([...S.own].filter(([i])=>!S.sel.has(i)).map(([i,q])=>({i,id:R[i].label,mode:"out",q})));
    S.setRegion=list=>{S.sel.clear(); S.own.clear(); brought.clear(); (Array.isArray(list)?list:[]).forEach(x=>{const r=x&&R[x.i]; if(!r) return; if(Number.isFinite(x.q)) S.own.set(x.i,x.q); if(x.mode==="custom"){const c=new Set((Array.isArray(x.atoms)?x.atoms:[]).map(k=>r.atoms[0]+k).filter(i=>A[i]&&A[i].res===x.i)); if(c.size) S.sel.set(x.i,{mode:"custom",custom:c})} else if(["side","sideca","full"].includes(x.mode)) S.sel.set(x.i,{mode:r.isAA?x.mode:"full",custom:null}); if(R[x.by]&&S.sel.has(x.i)) brought.set(x.i,x.by)})};
    /* residues within r of the region, nearest first, each with the atom that is nearest */
    const nearest=best=>[...best].map(([rid,[d,i]])=>({rid,d:Math.sqrt(d),i})).sort((a,b)=>a.d-b.d);
    S.near=(r,from)=>{const best=new Map(); for(const q of from||S.qm) within(A[q],r,(j,d2)=>{const k=A[j].res, b=best.get(k); if(!b||d2<b[0]) best.set(k,[d2,j])}); return nearest(best)};
    /* residues with a hydrogen bond to the region: N, O or S within 3.5 Å of one of its own, not joined by three bonds or fewer, and with a
       hydrogen of either no more than 2.6 Å from the other (where the structure has hydrogens) */
    S.bonded=()=>{const best=new Map(), polar=/^(N|O|S|F)$/, H=(a,b)=>S.adj[a].some(h=>A[h].el==="H"&&dist(A[h],A[b])<=2.6); for(const q of S.qm){if(!polar.test(A[q].el)) continue; const close=new Set([q]); let ring=[q]; for(let k=0;k<3;k++){ring=ring.flatMap(i=>S.adj[i]).filter(i=>!close.has(i)); ring.forEach(i=>close.add(i))}
      within(A[q],3.5,(j,d2)=>{const k=A[j].res, b=best.get(k); if(S.qm.has(j)||close.has(j)||!polar.test(A[j].el)||b&&b[0]<=d2) return; if(!S.noH&&!H(q,j)&&!H(j,q)) return; best.set(k,[d2,j])})} return nearest(best)};

    /* ---------------------------------------------------------------- charge, from the names of the residues and their hydrogens */
    S.estimate=set=>{
      let q=0; const notes=[], by=new Map(), unknown=[]; for(const i of set){const a=A[i]; let s=by.get(a.res); if(!s) by.set(a.res,s=new Set()); s.add(a.name.toUpperCase())}
      for(const [rid,names] of by){
        const r=R[rid], all=r.byName; let rn=r.resn.toUpperCase(); if(rn.length===4&&/^[NC]/.test(rn)&&AA.has(rn.slice(1))) rn=rn.slice(1);
        if(S.own.has(rid)){q+=S.own.get(rid);continue}
        const has=(...n)=>n.every(x=>names.has(x)), some=(...n)=>n.some(x=>names.has(x)), split=(...n)=>some(...n)&&!has(...n), note=(t,own)=>notes.push({rid,text:r.label+": "+t,own:!!own});
        if(r.isIon){const e=A[r.atoms[0]].el; q+=ION_Q[e]??0; if(!(e in ION_Q)||TMETALS.has(e)) note("charge taken as "+fmtQ(ION_Q[e]??0)+", check the oxidation state",true); continue}
        if(r.isWater||r.isCap) continue;
        if(r.isNuc){if(names.has("P")&&!["HOP2","H2OP","HOP3"].some(h=>all.has(h))) q-=1; continue}
        if(!r.isAA){unknown.push(rid);continue}
        if(["ASP","ASH","ASPP","ASPH"].includes(rn)){const prot=rn!=="ASP"||all.has("HD1")||all.has("HD2"); if(has("OD1","OD2")) q+=prot?0:-1; else if(split("OD1","OD2")) note("the carboxylate is split by the cut")}
        else if(["GLU","GLH","GLUP","GLUH"].includes(rn)){const prot=rn!=="GLU"||all.has("HE1")||all.has("HE2"); if(has("OE1","OE2")) q+=prot?0:-1; else if(split("OE1","OE2")) note("the carboxylate is split by the cut")}
        else if(["LYS","LYN","LSN"].includes(rn)){if(names.has("NZ")) q+=rn!=="LYS"||(r.hasH&&!all.has("HZ3"))?0:1}
        else if(rn==="ARG"){if(has("CZ","NH1","NH2","NE")) q+=1; else if(split("CZ","NH1","NH2","NE")) note("the guanidinium is split by the cut")}
        else if(["HIS","HIP","HID","HIE","HSP","HSD","HSE","HISH","HISD","HISE","HISA","HISB"].includes(rn)){if(has("ND1","NE2")){if(["HIP","HSP","HISH"].includes(rn)) q+=1; else if(rn==="HIS"){if(all.has("HD1")&&all.has("HE2")) q+=1; else if(!r.hasH) note("no hydrogens, taken as neutral",true)}}}
        else if(["CYS","CYM","CYX"].includes(rn)&&names.has("SG")){if(rn==="CYM") q-=1; else if(rn==="CYS"&&r.hasH&&!all.has("HG")&&!S.adj[all.get("SG")].some(j=>A[j].el==="S")) q-=1}
        /* C-terminal carboxylate: OXT (Amber), OT2 (CHARMM), OC2 (GROMACS), O2 with O1 (older OPLS-AA); a neutral COOH has one more H on the second oxygen */
        if(names.has("C")&&CTERM_O.some(n=>names.has(n)&&(n!=="O2"||all.has("O1")))&&!["HXT","HO","HOT2","HC2","HO2"].some(h=>all.has(h))) q-=1;
        if(names.has("N")&&(all.has("H3")||all.has("HT3"))) q+=1;
      }
      unknown.slice(0,6).forEach(rid=>notes.push({rid,text:R[rid].label+": charge taken as 0",own:true})); if(unknown.length>6) notes.push({rid:-1,text:`${unknown.length-6} more ligands: charge taken as 0`});
      return {q,notes};
    };

    /* ---------------------------------------------------------------- the bonds that are cut */
    S.update=()=>{
      loose(); const qm=new Set(); for(const [rid,e] of S.sel) for(const i of atomsFor(rid,e)) qm.add(i); S.qm=qm; const L=[], mm=new Map(), qq=new Map();
      for(const q of qm) for(const m of S.adj[q]) if(!qm.has(m)){L.push({q,m}); mm.set(m,(mm.get(m)||0)+1); qq.set(q,(qq.get(q)||0)+1)}
      for(const l of L){
        const a=A[l.q], b=A[l.m], d=l.d=dist(a,b), ra=R[a.res], rb=R[b.res]; const say=(sev,kind,msg)=>{l.sev=sev;l.kind=kind;l.msg=msg};
        if(b.el==="H") say("bad","hydrogen","Hydrogen left in MM"); else if(mm.get(l.m)>1) say("bad","shared",`MM atom bonded to ${mm.get(l.m)} QM atoms`);
        else if(a.el==="C"&&b.el==="C"){if(d<1.43) say("warn","short",`Short C-C (${d.toFixed(2)} Å), likely not a single bond`); else say("ok","cc","C-C single bond")}
        else if(ra.isAA&&rb.isAA&&a.res!==b.res&&((a.name==="C"&&b.name==="N")||(a.name==="N"&&b.name==="C"))) say("warn","peptide","Cuts a peptide bond (partly double)");
        else if(a.el==="S"&&b.el==="S") say("warn","disulfide","Cuts a disulfide"); else say("warn","polar",`Cuts a polar ${a.el}-${b.el} bond`);
        const dh=HCAP[a.el]??1.10, f=dh/d; l.h={x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f,z:a.z+(b.z-a.z)*f}; l.alpha=d/dh; l.multi=qq.get(l.q)>1;
      }
      S.links=L.sort((x,y)=>x.q-y.q||x.m-y.m); S.charge=S.estimate(qm); return S;
    };
    const num=v=>v===""||v==null||!Number.isFinite(+v)?null:Math.trunc(+v);
    S.q=O=>num(O.q)??S.charge.q; S.electrons=O=>{let e=0; for(const i of S.qm) e+=Z[A[i].el]??0; return e+S.links.length-S.q(O)}; S.mult=O=>num(O.m)??(S.electrons(O)%2===0?1:2);
    S.total=O=>num(O.tot)??S.estimate(A.map(a=>a.i)).q;

    /* ---------------------------------------------------------------- what to look at, and how to put it right */
    const hydro=i=>S.adj[i].filter(j=>A[j].el==="H"), at=(r,n)=>{const i=r.byName.get(n); return i==null?[]:[i]}, prevOf=r=>{const n=r.byName.get("N"), c=n==null?null:S.adj[n].find(j=>A[j].res!==r.id&&A[j].name==="C"); return c==null?null:R[A[c].res]}, nextOf=r=>{const c=r.byName.get("C"), n=c==null?null:S.adj[c].find(j=>A[j].res!==r.id&&A[j].name==="N"); return n==null?null:R[A[n].res]};
    S.prevOf=prevOf; S.nextOf=nextOf;
    /* the C=O of a residue, and its N-H with the alpha carbon: what a peptide bond needs on its other side for the cut to be between carbons */
    const carbonyl=r=>["C","O"].flatMap(n=>at(r,n)), amide=r=>{const n=at(r,"N"), ca=at(r,"CA"); return [...n,...n.flatMap(hydro),...ca,...ca.flatMap(hydro),...(r.resn==="PRO"?r.atoms.filter(i=>!BB_SIDECA.has(A[i].name.toUpperCase())):[])]};
    S.issues=O=>{
      const out=[], say=(sev,text,fixes,I)=>out.push({sev,text,fixes:fixes||[],atoms:I||[]}); if(!S.qm.size) return out;
      const lab=i=>`${R[A[i].res].label} ${A[i].name}`, bare=[...S.sel.keys()].filter(k=>!R[k].isIon&&!R[k].hasH);
      if(bare.length) say("bad",S.noH?"The structure has no hydrogens. Protonate it first: the electrons and the link atoms depend on them.":`No hydrogens in ${bare.slice(0,4).map(k=>R[k].label).join(", ")}${bare.length>4?" and others":""}. Protonate the structure first.`);
      const HL=S.links.filter(l=>l.kind==="hydrogen"); if(HL.length) say("bad",HL.length===1?`${lab(HL[0].m)} is left in MM, and its heavy atom is QM`:`${HL.length} hydrogens are left in MM, and their heavy atoms are QM`,[["Take them in",()=>S.set(HL.map(l=>l.m),true)]],HL.map(l=>l.m));
      const seen=new Set(); for(const l of S.links){
        if(["ok"].includes(l.sev)||l.kind==="hydrogen") continue; const a=A[l.q], b=A[l.m], ra=R[a.res], rb=R[b.res], t=`${lab(l.q)} to ${lab(l.m)}: `, F=[], take=["Take it in",()=>S.set([l.m,...hydro(l.m)],true)];
        if(l.kind==="shared"){if(seen.has(l.m)) continue; seen.add(l.m); say("bad",`${lab(l.m)} is in MM between ${S.links.filter(x=>x.m===l.m).length} QM atoms`,[take],[l.m]); continue}
        if(l.kind==="peptide"){
          if(a.name==="N") F.push([`Take in the C=O of ${rb.label}`,()=>S.set(carbonyl(rb),true)]);
          else{F.push(["Leave this C=O in MM",()=>S.set(carbonyl(ra).concat(CTERM_O.flatMap(n=>at(ra,n))),false)]); F.push([`Take in N-H and Cα of ${rb.label}`,()=>S.set(amide(rb),true)])}
        } else if(l.kind==="polar"&&a.res===b.res&&ra.isAA&&a.name==="CA"&&b.name==="N"){
          if(ra.byName.has("CB")) F.push(["Cut at Cα-Cβ instead",()=>S.mode(a.res,"side")]); const p=prevOf(ra); if(p) F.push([`Take in the N-H and the C=O of ${p.label}`,()=>{S.set([l.m,...hydro(l.m)],true);S.set(carbonyl(p),true)}]); else F.push(take);
        } else if(l.kind==="polar"&&a.res===b.res&&ra.isAA&&a.name==="N"&&b.name==="CA") F.push(["Take in the whole residue",()=>S.mode(b.res,"full")]);
        else if(l.kind==="disulfide") F.push([`Take in ${rb.label}`,()=>{if(!S.add(b.res,"side")) S.set([l.m],true)}]);
        else if(l.kind==="short") F.push([rb.isAA?`Take in the side chain of ${rb.label}`:`Take in the whole of ${rb.label}`,()=>S.mode(b.res,rb.isAA&&!BB_SIDECA.has(b.name)?"side":"full")]);
        else F.push(take);
        say("warn",t+l.msg.charAt(0).toLowerCase()+l.msg.slice(1),F,[l.q,l.m]);
      }
      if(S.electrons(O)%2!==0&&num(O.m)==null) say("warn","The number of electrons is odd, so the multiplicity is 2. Check the charge.",[["Set the charge","charge"]]);
      if([...S.qm].some(i=>TMETALS.has(A[i].el))&&num(O.m)==null) say("warn","There is a transition metal in QM: give the charge and the spin state yourself.",[["Set them","charge"]]);
      S.charge.notes.forEach(n=>say(n.own?"info":"warn",n.text,n.own&&n.rid>=0?[["Set its charge",n.rid]]:[],n.rid>=0?R[n.rid].atoms.slice():[]));
      const M=[...new Set(S.links.filter(l=>l.multi).map(l=>l.q))]; if(M.length) say("info",`${M.slice(0,3).map(lab).join(", ")}${M.length>3?" and others":""} ${M.length>1?"carry":"carries"} more than one link atom. Their hydrogens can come close to each other.`,[],M);
      const o={bad:0,warn:1,info:2}; return out.sort((x,y)=>o[x.sev]-o[y.sev]);
    };

    /* ---------------------------------------------------------------- what the programs read */
    const ranges=(N,dash)=>{const s=[...new Set(N)].sort((a,b)=>a-b), out=[]; for(let k=0;k<s.length;k++){let j=k; while(j+1<s.length&&s[j+1]===s[j]+1) j++; out.push(j>k?s[k]+dash+s[j]:String(s[k])); k=j} return out}, f6=v=>v.toFixed(6).padStart(13), sorted=()=>[...S.qm].sort((a,b)=>a-b);
    const ids=O=>O.numbering==="serial"?i=>A[i].serial:i=>i+1, order=O=>O.numbering==="serial"?"the serial numbers of the PDB file":"the order of the atoms in the file, from 1", ndx=N=>{const o=[]; for(let k=0;k<N.length;k+=15) o.push(N.slice(k,k+15).map(n=>String(n).padStart(6)).join(" ")); return o}, wrap=(w,n,pre)=>{const o=[]; for(let k=0;k<w.length;k+=n) o.push(pre+w.slice(k,k+n).join(" ")); return o};
    const shell=O=>{const r=parseFloat(O.move)||0; return r>0?new Set(S.near(r).map(x=>x.rid)):null}, base=O=>String(O.name||"structure").replace(/\.[^.]+$/,"").replace(/[^\w.-]+/g,"_")||"structure";
    const B={
      cp2k(O){
        const n=ids(O), Q=sorted(), pad=parseFloat(O.pad)||5, pts=Q.map(i=>A[i]).concat(S.links.map(l=>l.h)), ext=["x","y","z"].map(k=>{let lo=Infinity,hi=-Infinity; for(const p of pts){if(p[k]<lo) lo=p[k]; if(p[k]>hi) hi=p[k]} return hi-lo}), kinds=new Map(); for(const i of Q){const e=A[i].el; if(!kinds.has(e)) kinds.set(e,[]); kinds.get(e).push(n(i))}
        const o=[`! QM/MM region: ${Q.length} QM atoms, ${S.links.length} link atoms`,`! Atom numbers: ${order(O)}. They must match the order of the topology`,`! The QM atoms span ${ext.map(e=>e.toFixed(2)).join(" x ")} A, with ${pad} A more on each side`,"&QMMM","  &CELL",`    ABC ${ext.map(e=>(Math.ceil((e+2*pad)*10)/10).toFixed(1)).join(" ")}`,"    PERIODIC NONE","  &END CELL",`  ECOUPL ${O.ecoupl||"GAUSS"}`];
        if((O.ecoupl||"GAUSS")==="GAUSS") o.push("  USE_GEEP_LIB 12");
        for(const [e,L] of kinds) o.push(`  &QM_KIND ${e}`,...wrap(L,12,"    MM_INDEX "),"  &END QM_KIND");
        for(const l of S.links){const a=A[l.q], b=A[l.m]; o.push(`  &LINK  ! ${R[a.res].label} ${a.name} - ${R[b.res].label} ${b.name}, ${l.d.toFixed(3)} A`,`    QM_INDEX ${n(l.q)}`,`    MM_INDEX ${n(l.m)}`,"    QM_KIND H","    LINK_TYPE IMOMM",`    ALPHA_IMOMM ${O.alpha==="fixed"?"1.38":l.alpha.toFixed(3)}`,"  &END LINK")}
        o.push("&END QMMM","","! In &FORCE_EVAL / &DFT:",`!   CHARGE ${S.q(O)}`,`!   MULTIPLICITY ${S.mult(O)}`); if(S.mult(O)>1) o.push("!   UKS"); return [{name:"cp2k_qmmm.inc",text:o.join("\n")+"\n"}];
      },
      gromacs(O){
        const n=ids(O), Q=sorted().map(n).sort((a,b)=>a-b), e=[...new Set(S.links.map(l=>n(l.m)))].sort((a,b)=>a-b);
        return [{name:"qmmm.mdp",text:["; QM/MM with the CP2K interface of GROMACS (2022 or later, built with CP2K). Add these lines to your .mdp file","; gmx grompp -f md.mdp -c conf.gro -p topol.top -n index.ndx","qmmm-cp2k-active          = true","qmmm-cp2k-qmgroup         = QMatoms",`qmmm-cp2k-qmmethod        = ${O.gmx||"PBE"}`,`qmmm-cp2k-qmcharge        = ${S.q(O)}`,`qmmm-cp2k-qmmultiplicity  = ${S.mult(O)}`,...(O.gmx==="INPUT"?["; INPUT: give your own CP2K input with gmx grompp -qmi cp2k.inp"]:[]),`; GROMACS finds the ${plural(S.links.length,"bond")} that ${S.links.length===1?"is":"are"} cut in the topology and caps ${S.links.length===1?"it":"them"} with hydrogen`,""].join("\n")},
          {name:"qmmm.ndx",text:[`; ${order(O)}`,"[ QMatoms ]",...ndx(Q),...(e.length?["; MM atoms bonded to QM ones","[ QMMM_boundary ]",...ndx(e)]:[]),""].join("\n")}];
      },
      amber(O){
        const full=[], part=[]; for(const [rid,e] of [...S.sel].sort((x,y)=>x[0]-y[0])){const L=atomsFor(rid,e); if(L.length===R[rid].atoms.length) full.push(rid+1); else part.push(":"+(rid+1)+"@"+L.map(i=>A[i].name).join(","))}
        const n=ids(O), th=O.theory||"DFTB3";
        return [{name:"amber_qmmm.in",text:["! For sander (add ifqnt=1 to &cntrl). Residues are counted from 1 through the whole file, as in the prmtop"," &qmmm",`   qmmask='${[...(full.length?[":"+ranges(full,"-").join(",")]:[]),...part].join("|")}',`,`   qmcharge=${S.q(O)}, spin=${S.mult(O)},`,`   qm_theory='${th}', qmcut=${(parseFloat(O.qmcut)||10).toFixed(1)}, qmshake=0,`," /","",`! The same atoms by number (${order(O)})`,`! qmmask='@${ranges(sorted().map(n),"-").join(",")}'`,""].join("\n")}];
      },
      orca(O){
        const act=shell(O), Q=sorted(), rg=I=>wrap(ranges(I,":"),12,"    ").join("\n").trim();
        const o=[`# ${Q.length} QM atoms, ${S.links.length} link atoms (ORCA adds them). Atoms are counted from 0, in the order of the file`,`# The parameters come from your topology: orca_mm -convff -AMBER ${base(O)}.prmtop (or -CHARMM)`,`! QMMM ${O.orca||"PBE0 D4 def2-SVP"} ${/\bopt\b/i.test(O.orca||"")?"":"Opt"}`.trim(),"%qmmm",`  QMAtoms { ${rg(Q)} } end`];
        if(act){const I=[]; for(const a of A) if(S.qm.has(a.i)||act.has(a.res)) I.push(a.i); o.push(`  # what moves: whole residues within ${parseFloat(O.move)} A of the QM atoms`,`  ActiveAtoms { ${rg(I)} } end`)}
        o.push(`  ORCAFFFilename "${base(O)}.ORCAFF.prms"`,"end",`*pdbfile ${S.q(O)} ${S.mult(O)} ${base(O)}.pdb`,""); return [{name:"orca_qmmm.inp",text:o.join("\n")}];
      },
      oniom(O){
        const lk=new Map(), mv=shell(O), spec=String(O.link||"").trim()||"H", conn=O.conn!==false, q=S.q(O), m=S.mult(O); for(const l of S.links) if(!lk.has(l.m)) lk.set(l.m,l.q);
        let route=String(O.route??"opt nosymm geom=connectivity").trim(); if(conn&&!/geom\s*=\s*\(?[^\s]*connect/i.test(route)) route+=" geom=connectivity"; if(!conn) route=route.replace(/geom\s*=\s*connectivity/ig,"").replace(/\s+/g," ").trim();
        const o=[]; if(O.nproc) o.push("%nprocshared="+O.nproc); if(String(O.mem||"").trim()) o.push("%mem="+O.mem.trim()); if(String(O.chk||"").trim()) o.push("%chk="+O.chk.trim());
        o.push(`#p oniom(${String(O.method||"B3LYP/6-31G(d):UFF").trim()}) ${route}`.trim(),"",`QM/MM model: ${S.qm.size} QM atoms, ${S.links.length} link atoms`,"",`${S.total(O)} ${m} ${q} ${m} ${q} ${m}`);
        for(const a of A){const Q=S.qm.has(a.i); let l=a.el.padEnd(4)+String(Q||!mv||mv.has(a.res)?0:-1).padStart(4)+f6(a.x)+f6(a.y)+f6(a.z)+"  "+(Q?"H":"L"); if(!Q&&lk.has(a.i)) l+="  "+spec+" "+(lk.get(a.i)+1); o.push(l)}
        o.push(""); if(conn){for(const a of A){let l=" "+(a.i+1); for(const j of S.adj[a.i]) if(j>a.i) l+=" "+(j+1)+" 1.0"; o.push(l)} o.push("")} o.push(""); return [{name:"gaussian_oniom.gjf",text:o.join("\n")}];
      },
      select(O){
        const n=ids(O), Q=sorted(), out=[]; for(const [rid,e] of [...S.sel].sort((x,y)=>x[0]-y[0])){const r=R[rid], L=atomsFor(rid,e); let s=(r.chain?`chain ${r.chain} and `:"")+`resid ${r.resiStr} and resname ${r.resn}`; if(L.length!==r.atoms.length) s+=" and name "+L.map(i=>A[i].name).map(x=>/['*]/.test(x)?`"${x}"`:x).join(" "); out.push("("+s+")")}
        return [{name:"selections.txt",text:["# VMD, by atom (from 0, in the order of the file)","index "+ranges(Q,"-").map(x=>x.replace("-"," to ")).join(" "),"","# VMD, by residue",out.join(" or\n"),"",`# PyMOL${O.numbering==="serial"?"":", by atom (from 0, in the order of the file)"}`,"select qm, "+(O.numbering==="serial"?"id ":"rank ")+ranges(O.numbering==="serial"?Q.map(n):Q,"-").join("+"),""].join("\n")}];
      },
      xyz(O){const Q=sorted(), o=[String(Q.length+S.links.length),`QM region with link hydrogens, charge ${S.q(O)}, multiplicity ${S.mult(O)}`]; for(const i of Q){const a=A[i]; o.push(a.el.padEnd(3)+f6(a.x)+f6(a.y)+f6(a.z))} for(const l of S.links) o.push("H  "+f6(l.h.x)+f6(l.h.y)+f6(l.h.z)); return [{name:"qm_region.xyz",text:o.join("\n")+"\n"}]},
      cuts(O){const n=ids(O), c=x=>/[",]/.test(String(x))?`"${String(x).replace(/"/g,'""')}"`:x; return [{name:"cuts.csv",text:[["qm_index","qm_residue","qm_atom","mm_index","mm_residue","mm_atom","distance_A","verdict","note"],...S.links.map(l=>{const a=A[l.q], b=A[l.m]; return [n(l.q),R[a.res].label,a.name,n(l.m),R[b.res].label,b.name,l.d.toFixed(3),l.sev,l.msg]})].map(r=>r.map(c).join(",")).join("\n")+"\n"}]}
    };
    const plural=(n,w)=>`${n} ${w}${n===1?"":"s"}`;
    S.files=(kind,O)=>S.qm.size&&B[kind]?B[kind](O||{}):[]; S.kinds=Object.keys(B);
    /* for the drawing: the same atoms in the same order, with elements and chains where 3Dmol looks for them */
    S.pdb=()=>{const o=A.map(a=>{let l=a.line.padEnd(80," "); if(l[21]===" "&&a.chain) l=l.slice(0,21)+a.chain[0]+l.slice(22); return l.slice(0,6)+String((a.i+1)%100000).padStart(5," ")+l.slice(11,16)+" "+l.slice(17,76)+a.el.toUpperCase().padStart(2," ")+l.slice(78)}); o.push("END"); return o.join("\n")};
    S.update(); return S;
  }
  return Object.assign(open,{parse,fmtQ,METALS,TMETALS});
})();

})();
