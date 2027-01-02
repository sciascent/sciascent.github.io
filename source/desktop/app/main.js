/* SciAscent for computers, Windows and macOS. The pages are those of the Android app (dist/site); this file is what the Java classes are there:

   app://sciascent/...        the pages, from the program itself. A scheme of our own, so there is no port, no other program or web
                              page can reach it, and the pages keep their storage whatever happens to the network
   /api/backup/*, /DATE_...   the backup folder: a copy inside the user's profile and one in Documents/SciAscent (backups.js)
   /api/keep                  the key for GitHub, encrypted by the system for this user (DPAPI on Windows, the Keychain on a Mac)
   /api/inbox                 what was dropped, pasted or sent here, until the page has taken it
   /api/relay                 for the few services that a page cannot ask directly

   Nothing else is contacted: requests of the pages go through the same list of hosts as on the phone (their content security
   policy), and this file makes none of its own. There is no telemetry. Whether there is a newer version is asked by Main
   (src/lib/update.js); the download is the browser's, and nothing is installed from here. */
"use strict";
const { app, BrowserWindow, Menu, Notification, clipboard, dialog, ipcMain, nativeImage, nativeTheme, net, powerMonitor, protocol, safeStorage, screen, session, shell } = require("electron");
const fs = require("fs"), path = require("path"), os = require("os");
const { Backups } = require("./backups"), { Inbox } = require("./inbox"), { Reminders } = require("./reminders");

const HOST = "sciascent", ORIGIN = "app://" + HOST, SITE = path.join(__dirname, "site"), WIN = process.platform === "win32", MAC = process.platform === "darwin";
const SUITES = { "control-center": "SciAscent", "lab-notebook": "Lab notebook", "literature-hub": "Literature hub", "hpc-workbench": "Workbench", "structure-studio": "Structure studio", "paper-kit": "Paper kit" };
const TYPES = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", json: "application/json; charset=utf-8", webmanifest: "application/manifest+json; charset=utf-8", png: "image/png", svg: "image/svg+xml", txt: "text/plain; charset=utf-8", md: "text/markdown; charset=utf-8", woff2: "font/woff2" };
const RELAY = new Set(["search.rcsb.org", "data.rcsb.org", "files.rcsb.org", "rest.uniprot.org", "alphafold.ebi.ac.uk"]), RELAY_MAX = 30 * 1024 * 1024;
const NAME = /^[a-z0-9][a-z0-9-]{0,47}$/;

/* --data DIR: another place for everything (tests, a second set of data on one computer) */
const arg = n => { const i = process.argv.findIndex(a => a === "--" + n || a.startsWith("--" + n + "=")); return i < 0 ? "" : process.argv[i].includes("=") ? process.argv[i].split("=").slice(1).join("=") : process.argv[i + 1] || ""; };
app.setName("SciAscent"); if (arg("data")) app.setPath("userData", path.resolve(arg("data")));
const AUMID = "io.researchsuites.sciascent"; if (WIN) app.setAppUserModelId(AUMID);
protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true } }]);
app.enableSandbox();
/* The browser inside would otherwise look for parts and dictionaries of its own on the web. Those ways are closed one by one, and
   whatever may be left cannot find anybody: only the hosts of the pages' own list (CONNECT in build.py) have an address here. */
for (const s of ["disable-component-update", "disable-background-networking", "disable-domain-reliability", "disable-sync", "no-pings"]) app.commandLine.appendSwitch(s);
app.commandLine.appendSwitch("component-updater", "url-source=https://127.0.0.1:9/");
app.commandLine.appendSwitch("disable-features", "OptimizationHints,MediaRouter,DialMediaRouteProvider,AutofillServerCommunication,LiveCaption,OnDeviceWebSpeechAvailable,OnDeviceSpeechRecognition,SpeechRecognition" + (MAC ? "" : ",SkiaGraphite,WebGPUService"));      // a Mac has no other way to draw than Graphite: without it there is no 3D, and no structure
/* structures are drawn without a graphics card too (a remote desktop, a virtual machine); the only pages here are our own */
app.commandLine.appendSwitch("enable-unsafe-swiftshader");
const HOSTS = [...new Set((/connect-src ([^;"]+)/.exec(fs.readFileSync(path.join(SITE, "control-center.html"), "utf8")) || ["", ""])[1].match(/https:\/\/[a-z0-9.-]+/g) || [])].map(u => u.slice(8));
app.commandLine.appendSwitch("host-resolver-rules", ["MAP * ~NOTFOUND", ...HOSTS.map(h => "EXCLUDE " + h), "EXCLUDE localhost", "EXCLUDE 127.0.0.1"].join(", "));
app.on("session-created", s => { s.setSpellCheckerDictionaryDownloadURL("app://none/"); s.setSpellCheckerEnabled(false); });
if (!app.requestSingleInstanceLock()) app.exit(0);

/* a Mac opens files by an event, not by arguments, and often before there is a window: dropped on the icon in the Dock, or "Open with" */
const opened = []; let begun = false, late = null;
app.on("open-file", (e, f) => { e.preventDefault(); opened.push(f); if (begun) { clearTimeout(late); late = setTimeout(() => bring(opened.splice(0)), 150); } });
const bring = files => files.length ? handle([...process.argv.slice(0, app.isPackaged ? 1 : 2), ...files], "/") : null;

const home = (...p) => path.join(app.getPath("userData"), ...p);
let store, inbox, look = { bg: "#000000", ink: "#94969F", mode: "dark" };
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return d; } };
const writeSafe = (f, data) => { const t = f + ".part"; fs.writeFileSync(t, data); fs.renameSync(t, f); };

/* ---------------------------------------------------------------- what the pages ask for */
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": TYPES.json, "Cache-Control": "no-cache" } });
const no = (status, error) => json({ ok: false, error }, status);
async function answer(req) {
  const u = new URL(req.url); if (u.host !== HOST) return no(403, "unknown host name");
  let p; try { p = decodeURIComponent(u.pathname).replace(/^\/+/, ""); } catch (e) { return no(400, "bad address"); }
  const q = u.searchParams, get = req.method === "GET" || req.method === "HEAD";
  if (p === "api/backup/ping" && get) return json({ ok: true, dir: store.where(), keep: store.keep, relay: true, relay_hosts: [...RELAY], app: "desktop" });
  if (p === "api/backup/list" && get) { const s = q.get("suite") || "", a = q.get("app"); return NAME.test(s) && (a == null || NAME.test(a)) ? json({ ok: true, files: store.list(s, a) }) : no(400, "bad suite or app"); }
  if (p === "api/backup/save" && req.method === "POST") {
    let j; try { j = JSON.parse(await req.text()); } catch (e) { return no(400, "not JSON"); }
    const { suite, app: a, tag = "", payload } = j || {}; if (!NAME.test(suite || "") || !NAME.test(a || "") || !["", "pre-restore"].includes(tag) || !payload || typeof payload !== "object" || Array.isArray(payload)) return no(400, "bad suite, app or payload");
    try { const x = store.save(suite, a, tag, Buffer.from(JSON.stringify(payload), "utf8")); return json({ ok: true, ...x }); } catch (e) { return no(500, String(e.message || e)); }
  }
  if (p === "api/keep") {
    const n = q.get("name") || ""; if (!NAME.test(n)) return no(400, "bad name");
    if (get) return json({ ok: true, value: keep(n) }); const v = req.headers.get("x-keep"); if (req.method !== "POST" || v == null) return no(400, "bad request");
    try { keep(n, v.trim() === "-" ? "" : v.trim()); return json({ ok: true }); } catch (e) { return no(500, "could not be kept"); }
  }
  if (p === "api/inbox" && get) return json(inbox.now());
  if (p === "api/inbox/done" && req.method === "POST") { inbox.done(q.get("id") || ""); return json({ ok: true, id: "" }); }
  if (/^api\/inbox\/\d$/.test(p) && get) { const b = inbox.file(+p.slice(-1)); return b ? new Response(b, { headers: { "Content-Type": "application/octet-stream" } }) : no(404, "not found"); }
  if (p === "api/relay" && get) return relay(q.get("url") || "", req.headers.get("accept"));
  if (p.startsWith("api/")) return no(404, "not found");
  if (store.FILE.test(p)) { const b = store.read(p); return b ? new Response(b, { headers: { "Content-Type": TYPES.json, "Cache-Control": "no-cache" } }) : no(404, "not found"); }
  if (!get) return no(405, "method not allowed");
  const f = path.normalize(path.join(SITE, p || "index.html")); if (!f.startsWith(SITE + path.sep) || p.includes("\0")) return no(404, "not found");
  try { return new Response(await fs.promises.readFile(f), { headers: { "Content-Type": TYPES[path.extname(f).slice(1)] || "application/octet-stream", "X-Content-Type-Options": "nosniff" } }); } catch (e) { return new Response("Not found: " + p, { status: 404, headers: { "Content-Type": TYPES.txt } }); }
}
/* the key for GitHub. safeStorage hands it to the system, which encrypts it for this user of this computer */
function keep(name, value) {
  const f = home("keep.json"), all = readJson(f, {}); if (value === undefined) { try { return all[name] ? safeStorage.decryptString(Buffer.from(all[name], "base64")) : ""; } catch (e) { return ""; } }
  if (value) all[name] = safeStorage.encryptString(value).toString("base64"); else delete all[name]; writeSafe(f, JSON.stringify(all));
}
async function relay(url, accept) {
  const fine = x => { try { const u = new URL(x); return u.protocol === "https:" && RELAY.has(u.hostname) && !u.username && !u.port; } catch (e) { return false; } };
  for (let i = 0; i < 5; i++) {
    if (!fine(url)) return no(403, "address not allowed"); let r;
    try { r = await net.fetch(url, { headers: { Accept: accept || "application/json" }, redirect: "manual", credentials: "omit", signal: AbortSignal.timeout(30000) }); } catch (e) { return no(502, "could not reach " + new URL(url).hostname); }
    if (r.status >= 300 && r.status < 400 && r.headers.get("location")) { url = new URL(r.headers.get("location"), url).href; continue; }
    const b = Buffer.from(await r.arrayBuffer()); if (b.length > RELAY_MAX) return no(502, "response too large"); const h = { "Content-Type": r.headers.get("content-type") || "application/octet-stream", "Content-Security-Policy": "sandbox" };
    for (const k of ["X-Total-Results", "Link"]) if (r.headers.get(k)) h[k] = r.headers.get(k); return new Response(b, { status: r.status === 304 ? 200 : r.status, headers: h });
  }
  return no(502, "too many redirects");
}

/* ---------------------------------------------------------------- windows */
const ours = u => { try { const x = new URL(u); return x.protocol === "app:" && x.host === HOST; } catch (e) { return false; } };
const outside = u => { try { if (/^(https?|mailto):$/.test(new URL(u).protocol)) shell.openExternal(u); } catch (e) { /* not an address */ } };
const suiteOf = u => { const m = /\/([a-z-]+)\.html/.exec(u || ""); return m && SUITES[m[1]] ? m[1] : "control-center"; };
const icon = (s = "control-center") => path.join(app.isPackaged ? process.resourcesPath : __dirname, "icons", s + (WIN ? ".ico" : ".png"));
const bar = () => ({ color: look.bg, symbolColor: look.ink, height: 38 });          /* a Mac takes only the height and keeps its three buttons on the left */
const windows = () => BrowserWindow.getAllWindows().filter(w => w.sci);
/* where the window was, whatever it showed last, and never off the screen */
function place() {
  const b = readJson(home("windows.json"), {}).last, area = screen.getPrimaryDisplay().workAreaSize, w = Math.min(1240, area.width), h = Math.min(860, area.height); if (!b) return { width: w, height: h };
  const on = screen.getAllDisplays().some(d => b.x + 80 < d.workArea.x + d.workArea.width && b.x + b.width - 80 > d.workArea.x && b.y >= d.workArea.y - 10 && b.y + 40 < d.workArea.y + d.workArea.height);
  const taken = windows().some(o => { const p = o.getPosition(); return p[0] === b.x && p[1] === b.y; }), size = { width: Math.max(380, b.width), height: Math.max(420, b.height) }; return on && !taken ? { x: b.x, y: b.y, ...size, max: b.max } : size;
}
function open(url, from) {
  const p = place();
  const w = new BrowserWindow({ ...p, minWidth: 360, minHeight: 420, show: false, backgroundColor: look.bg, title: "SciAscent", ...(MAC ? { trafficLightPosition: { x: 14, y: 12 } } : { icon: icon() }), autoHideMenuBar: true, titleBarStyle: "hidden", titleBarOverlay: bar(),
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, spellcheck: false, backgroundThrottling: false } });
  /* what the taskbar opens when this window is pinned there */
  if (WIN && app.isPackaged) try { w.setAppDetails({ appId: AUMID, appIconPath: process.execPath, appIconIndex: 0, relaunchCommand: `"${process.execPath}"`, relaunchDisplayName: "SciAscent" }); } catch (x) { /* only a pin */ }
  w.sci = true; if (p.max) w.maximize(); const c = w.webContents;
  w.once("ready-to-show", () => { w.show(); w.focus(); }); setTimeout(() => { if (!w.isDestroyed() && !w.isVisible()) w.show(); }, 4000);
  c.setWindowOpenHandler(({ url: u }) => { if (ours(u)) open(u); else outside(u); return { action: "deny" }; });
  c.on("will-navigate", e => { if (!ours(e.url)) { e.preventDefault(); outside(e.url); } }); c.on("will-frame-navigate", e => { if (!e.isMainFrame && !ours(e.url) && !/^(about|blob|data):/.test(e.url)) { e.preventDefault(); outside(e.url); } });
  c.on("context-menu", (e, x) => words(w, x)); c.on("render-process-gone", (e, d) => { if (d.reason !== "clean-exit" && !w.isDestroyed()) { const now = Date.now(); w.fell = (w.fell || []).filter(t => now - t < 6e4).concat(now); if (w.fell.length < 4) c.reload(); } });
  w.on("app-command", (e, k) => { if (k === "browser-backward") back(w); else if (k === "browser-forward" && c.navigationHistory.canGoForward()) c.navigationHistory.goForward(); });
  const note = () => { if (w.isDestroyed() || w.isMinimized() || w.isFullScreen()) return; try { writeSafe(home("windows.json"), JSON.stringify({ last: { ...w.getNormalBounds(), max: w.isMaximized() } })); } catch (x) { /* next time */ } };
  let t; for (const ev of ["resize", "move"]) w.on(ev, () => { clearTimeout(t); t = setTimeout(note, 600); });
  /* the page gets a moment to write its backups and to tell the other devices; the window is gone from sight at once */
  w.on("close", e => { note(); if (w.left || c.isCrashed()) return; e.preventDefault(); if (w.leaving) return; w.leaving = true;
    if (MAC && w.isFullScreen()) { w.once("leave-full-screen", () => { if (!w.isDestroyed()) w.hide(); }); w.setFullScreen(false); } else w.hide();          /* a full screen that is only hidden leaves a black one behind */
    c.send("desk:leaving"); setTimeout(() => leave(w), 15000); });
  w.loadURL(url || ORIGIN + "/control-center.html"); if (from) from.focus(); return w;
}
const leave = w => { if (!w.isDestroyed() && !w.left) { w.left = true; w.close(); } };
/* back to the page before this one; inside a suite the apps of one page count as one */
function back(w) { const h = w.webContents.navigationHistory, L = h.getAllEntries(), i = h.getActiveIndex(), at = u => u.split(/[?#]/)[0]; for (let k = i - 1; k >= 0; k--) if (at(L[k].url) !== at(L[i].url) && ours(L[k].url)) { h.goToIndex(k); return true; } return false; }
const canBack = w => { const h = w.webContents.navigationHistory, L = h.getAllEntries(), i = h.getActiveIndex(), at = u => u.split(/[?#]/)[0]; return L.slice(0, i).some(x => at(x.url) !== at(L[i].url) && ours(x.url)); };
/* SciAscent is one program with everything inside: a suite asked for from outside (the taskbar, the Dock, "Send to") opens in the window that
   is there. Only while something is being written in it, in a dialog or a text field, it gets a second one, so that nothing typed is lost */
let front = null; app.on("browser-window-focus", (e, w) => { if (w.sci) front = w; });
const WRITING = "(function f(d){const typed=e=>e.value&&e.value!==e.defaultValue&&(e.tagName==='TEXTAREA'||/^(text|url|email|number|date|time)$/.test(e.type));return [...d.querySelectorAll('dialog[open]:not(.lk-hub)')].some(x=>[...x.querySelectorAll('textarea,input')].some(typed))||!!(d.activeElement&&d.activeElement.tagName==='TEXTAREA'&&typed(d.activeElement))||[...d.querySelectorAll('iframe')].some(i=>{try{return f(i.contentDocument)}catch(e){return false}})})(document)";
async function show(suite, hash) {
  const url = ORIGIN + "/" + suite + ".html" + (hash || ""), L = windows().filter(w => !w.leaving), is = w => suiteOf(w.webContents.getURL()) === suite, there = L.find(w => w === front && is(w)) || L.find(is) || (L.includes(front) ? front : L[0]);
  if (!there) return open(url); const same = is(there);
  if (!same && await Promise.race([there.webContents.executeJavaScript(WRITING).catch(() => false), new Promise(k => setTimeout(k, 1500, false))])) return open(url);
  if (there.isDestroyed() || there.leaving) return open(url);
  if (there.isMinimized()) there.restore(); there.show(); there.focus(); if (hash || !same) there.webContents.loadURL(url); return there;
}
/* right-click on a text field, a selection or a link: the app's own menus keep the rest */
function words(w, x) {
  const t = [];
  if (x.isEditable) t.push({ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }); else if (x.selectionText.trim()) t.push({ role: "copy" });
  if (/^(https?|mailto):/.test(x.linkURL)) t.push({ label: "Copy the address of the link", click: () => clipboard.writeText(x.linkURL.replace(/^mailto:/, "")) }); if (t.length) Menu.buildFromTemplate(t).popup({ window: w });
}

/* ---------------------------------------------------------------- questions: Electron has no prompt(), and a page waits for the answer */
function ask(w, kind, text, value, k) {
  return new Promise(done => {
    const esc = s => String(s ?? "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m])), c = (n, d) => /^#[0-9a-f]{6}$/i.test((k || {})[n]) ? k[n] : d, lines = String(text).split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 58)), 0);
    const d = new BrowserWindow({ parent: w, modal: true, width: 460, height: Math.min(620, 118 + lines * 21 + (kind === "prompt" ? 62 : 0)), useContentSize: true, show: false, frame: false, resizable: false, minimizable: false, maximizable: false, skipTaskbar: true, backgroundColor: c("bg", "#0A0A0C"), title: "SciAscent",
      webPreferences: { preload: path.join(__dirname, "ask.js"), partition: "ask", contextIsolation: true, sandbox: true } });
    let out = null; const id = d.webContents.id, on = (e, v) => { if (e.sender.id === id) { out = v; d.close(); } }; ipcMain.on("ask:done", on);
    d.on("closed", () => { ipcMain.removeListener("ask:done", on); done(out); if (!w.isDestroyed()) { w.focus(); w.webContents.focus(); } }); d.once("ready-to-show", () => { d.center(); d.show(); });
    d.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(`<!doctype html><meta charset="utf-8"><title>SciAscent</title><style>html,body{margin:0;height:100%}body{font:15px/1.4 "Segoe UI",system-ui,sans-serif;color:${c("ink", "#F7F8FC")};background:${c("bg", "#0A0A0C")};box-sizing:border-box;border:1px solid ${c("line", "#3C3C44")};padding:22px 22px 18px;display:flex;flex-direction:column;gap:14px;-webkit-app-region:drag;user-select:none}p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;overflow:auto;flex:1}
input{-webkit-app-region:no-drag;font:inherit;color:inherit;background:${c("field", "#070708")};border:1px solid ${c("line", "#3C3C44")};border-radius:10px;padding:10px 12px;outline:none}input:focus{border-color:${c("accent", "#4FE8FF")}}div{display:flex;justify-content:flex-end;gap:8px}button{-webkit-app-region:no-drag;font:inherit;border:0;border-radius:10px;padding:9px 18px;min-width:84px;cursor:pointer;color:inherit;background:transparent}button:hover{background:${c("field", "#070708")}}
.go{font-weight:600;color:${c("on", "#000000")}!important;background:linear-gradient(90deg,${c("g1", "#2EF2FF")},${c("g2", "#5B7CFF")},${c("g3", "#B44DFF")})!important}button:focus-visible{outline:2px solid ${c("accent", "#4FE8FF")};outline-offset:2px}</style><p>${esc(text)}</p>${kind === "prompt" ? `<input id="v" value="${esc(value)}" spellcheck="false">` : ""}<div>${kind === "alert" ? "" : '<button id="no">Cancel</button>'}<button id="ok" class="go">OK</button></div>`));
  });
}

/* ---------------------------------------------------------------- reminders (reminders.js): a notification of the system, and a tap on it opens the page it is about */
const shown = new Set();          /* a notification that is no longer held anywhere is gone with its click */
function tell(i) {
  const go = () => { const m = /^([a-z-]+)\.html(.*)$/.exec(i.open || ""); return m && SUITES[m[1]] ? show(m[1], m[2]) : show("control-center"); };
  /* where the system shows none (a Mac that has not been asked, or one that says no to a program without a developer's signature): a small window */
  const plain = () => { if (WIN) shell.beep(); dialog.showMessageBox({ type: "info", title: "SciAscent", message: i.title, detail: i.text, buttons: ["Open", "Close"], defaultId: 0, cancelId: 1, noLink: true }).then(r => { if (r.response === 0) go(); }).catch(() => {}); };
  if (!Notification.isSupported()) return plain();
  const n = new Notification({ title: i.title, body: i.text, ...(MAC ? { sound: "default" } : { icon: icon() }), ...(i.kind === "timer" ? { urgency: "critical", timeoutType: "never" } : {}) }); let failed = false;
  shown.add(n); n.on("click", () => { shown.delete(n); go(); }); n.on("close", () => shown.delete(n)); n.on("failed", () => { shown.delete(n); if (!failed) { failed = true; plain(); } });
  n.show(); if (WIN) for (const w of windows()) if (!w.isFocused()) { w.flashFrame(true); w.once("focus", () => w.flashFrame(false)); }
}
const reminders = new Reminders(tell);

/* ---------------------------------------------------------------- the bridge of the pages (preload.js) */
const saved = new Map(); const from = e => { const w = BrowserWindow.fromWebContents(e.sender); return w && w.sci && ours(e.senderFrame ? e.senderFrame.url : "") ? w : null; };
ipcMain.on("desk:bars", (e, b) => {
  const w = from(e); if (!w || !b || !/^#[0-9a-f]{6}$/i.test(b.bg) || !/^#[0-9a-f]{6}$/i.test(b.ink)) return; look = { bg: b.bg, ink: b.ink, mode: b.mode === "light" ? "light" : "dark" }; nativeTheme.themeSource = look.mode;
  for (const x of windows()) { x.setBackgroundColor(look.bg); try { x.setTitleBarOverlay(bar()); } catch (err) { /* a system without it */ } } try { writeSafe(home("look.json"), JSON.stringify(look)); } catch (err) { /* next time */ }
});
ipcMain.on("desk:ask", (e, q) => { const w = from(e); if (!w) { e.returnValue = null; return; } ask(w, q.kind, q.text, q.value, q.look).then(v => { try { e.returnValue = v; } catch (x) { /* the page is gone */ } }); });
ipcMain.on("desk:info", e => { e.returnValue = from(e) ? { platform: process.platform, arch: app.runningUnderARM64Translation ? "arm64" : process.arch, host: os.hostname(), version: app.getVersion() } : null; });
ipcMain.on("desk:canBack", e => { const w = from(e); e.returnValue = !!w && canBack(w); });
ipcMain.on("desk:back", e => { const w = from(e); if (w) back(w); });
ipcMain.on("desk:left", e => { const w = from(e); if (w && w.leaving) leave(w); });
ipcMain.on("desk:folder", e => { if (from(e)) shell.openPath(store.shown()); });
ipcMain.on("desk:remind", (e, list) => { if (from(e)) reminders.take(list); });
ipcMain.on("desk:show", (e, id) => { if (from(e) && saved.has(id)) shell.showItemInFolder(saved.get(id)); });
ipcMain.handle("desk:share", (e, x) => from(e) ? inbox.add(x || {}) : "");

/* what a page saves goes to Downloads, beside a file of the same name if there is one */
function downloads(ses) {
  ses.on("will-download", (e, item, c) => {
    const dir = app.getPath("downloads"), n = item.getFilename().replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").replace(/^[. ]+|[. ]+$/g, "") || "download", ext = path.extname(n), stem = n.slice(0, n.length - ext.length); let f = path.join(dir, n); for (let i = 2; fs.existsSync(f); i++) f = path.join(dir, `${stem} (${i})${ext}`);
    item.setSavePath(f); item.once("done", (x, state) => { const id = String(Date.now()) + saved.size; if (state === "completed") saved.set(id, f); if (!c.isDestroyed()) c.send("desk:saved", { ok: state === "completed", name: path.basename(f), id }); });
  });
}

/* ---------------------------------------------------------------- started with something: a suite, or files from "Send to" */
function handle(argv, cwd) {
  const L = argv.slice(app.isPackaged ? 1 : 2), o = L.map(a => /^--open=([a-z-]+)$/.exec(a)).find(Boolean), files = L.filter(a => !a.startsWith("-")).map(a => path.resolve(cwd || process.cwd(), a)).filter(f => { try { return fs.statSync(f).isFile(); } catch (e) { return false; } });
  if (files.length) { const id = inbox.addFiles(files); if (id) return show("control-center", "#import-" + id); }
  if (o && SUITES[o[1]]) return show(o[1]);
  const w = windows().filter(x => !x.leaving)[0]; if (!w) return open(); if (w.isMinimized()) w.restore(); w.show(); w.focus(); return w;
}
app.on("second-instance", (e, argv, cwd) => { app.whenReady().then(() => handle(argv, cwd)); });
/* on a Mac a program stays when its last window is closed, and its icon opens a new one. Quitting closes the windows first, and each of them
   gets its moment (see "close" above), which stops the quitting: it is taken up again when the last one is gone. Not when the Mac itself is
   being shut down: that must not wait for anybody, and what was typed is stored already */
let quitting = false;
app.on("activate", () => { if (app.isReady() && !windows().some(w => !w.leaving)) { quitting = false; open(); } });
app.on("before-quit", () => { quitting = true; });
app.on("window-all-closed", () => { if (!MAC || quitting) app.quit(); });
app.on("web-contents-created", (e, c) => { c.on("will-attach-webview", x => x.preventDefault()); });

function menu() {
  if (MAC) return macMenu();
  const here = f => () => { const w = BrowserWindow.getFocusedWindow(); if (w && w.sci) f(w); }, go = s => () => { const w = BrowserWindow.getFocusedWindow(); if (w && w.sci) w.loadURL(ORIGIN + "/" + s + ".html"); else show(s); };
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: "SciAscent", submenu: [{ label: "New window", accelerator: "CmdOrCtrl+N", click: () => open() }, ...Object.entries(SUITES).map(([s, n], i) => ({ label: s === "control-center" ? "Today" : n, accelerator: "CmdOrCtrl+" + (i + 1), click: go(s) })), { label: "Search everything", accelerator: "CmdOrCtrl+K", click: here(w => w.loadURL(ORIGIN + "/control-center.html#search")) },
      { type: "separator" }, { label: "Close window", accelerator: "CmdOrCtrl+W", click: here(w => w.close()) }, { role: "quit", accelerator: "CmdOrCtrl+Q" }] },
    { label: "Edit", submenu: [{ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }] },
    { label: "View", submenu: [{ label: "Back", accelerator: "Alt+Left", click: here(back) }, { role: "reload" }, { role: "zoomIn" }, { role: "zoomIn", accelerator: "CmdOrCtrl+=", visible: false }, { role: "zoomOut" }, { role: "resetZoom" }, { role: "togglefullscreen" }, { role: "toggleDevTools" }] }]));
  if (WIN) app.setUserTasks(Object.entries(SUITES).slice(1).map(([s, n]) => ({ program: process.execPath, arguments: "--open=" + s, iconPath: icon(s), iconIndex: 0, title: n, description: "Open " + n })));
}

/* what a Mac expects of a program: its own menu with About, Hide and Quit, a Window menu, and Command where Windows has Ctrl. Option with an
   arrow moves by a word in a text there, so Back is Command and [ */
function macMenu() {
  const win = () => { const w = BrowserWindow.getFocusedWindow(); return w && w.sci ? w : null; }, here = f => () => { const w = win(); if (w) f(w); }, go = s => () => { const w = win(); if (w) w.loadURL(ORIGIN + "/" + s + ".html"); else show(s); }, line = { type: "separator" };
  app.setAboutPanelOptions({ applicationName: "SciAscent", applicationVersion: app.getVersion(), version: "", copyright: "MIT licence" });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: "SciAscent", submenu: [{ role: "about", label: "About SciAscent" }, line, { role: "services" }, line, { role: "hide", label: "Hide SciAscent" }, { role: "hideOthers" }, { role: "unhide" }, line, { role: "quit", label: "Quit SciAscent" }] },
    { label: "File", submenu: [{ label: "New Window", accelerator: "Cmd+N", click: () => open() }, { label: "Open the Backup Folder", click: () => shell.openPath(store.shown()) }, line, { label: "Close Window", accelerator: "Cmd+W", click: () => { const w = BrowserWindow.getFocusedWindow(); if (w) w.close(); } }] },
    { label: "Edit", submenu: [{ role: "undo" }, { role: "redo" }, line, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }] },
    { label: "Go", submenu: [{ label: "Back", accelerator: "Cmd+[", click: here(back) }, line, ...Object.entries(SUITES).map(([s, n], i) => ({ label: s === "control-center" ? "Today" : n, accelerator: "Cmd+" + (i + 1), click: go(s) })), line, { label: "Search Everything", accelerator: "Cmd+K", click: () => { const w = win(); if (w) w.loadURL(ORIGIN + "/control-center.html#search"); else show("control-center", "#search"); } }] },
    { label: "View", submenu: [{ role: "reload" }, line, { role: "zoomIn" }, { role: "zoomIn", accelerator: "Cmd+=", visible: false }, { role: "zoomOut" }, { role: "resetZoom" }, line, { role: "togglefullscreen" }, { role: "toggleDevTools" }] },
    { role: "windowMenu" }]));
  if (app.dock) app.dock.setMenu(Menu.buildFromTemplate(Object.entries(SUITES).map(([s, n]) => ({ label: s === "control-center" ? "Today" : n, click: () => show(s) }))));
}

app.whenReady().then(() => {
  if (process.platform === "linux" && !safeStorage.isEncryptionAvailable()) safeStorage.setUsePlainTextEncryption(true);      /* no keyring there; Windows and macOS always have one */
  look = { ...look, ...readJson(home("look.json"), {}) }; nativeTheme.themeSource = look.mode === "light" ? "light" : "dark";
  const docs = arg("documents") || (() => { try { return app.getPath("documents"); } catch (e) { return os.homedir(); } })(); if (arg("downloads")) app.setPath("downloads", path.resolve(arg("downloads")));
  store = new Backups(home("backups"), [path.join(docs, "SciAscent"), path.join(os.homedir(), "SciAscent")]); inbox = new Inbox(home("inbox"), nativeImage);
  const ses = session.defaultSession; ses.protocol.handle("app", req => answer(req).catch(e => no(500, String(e && e.message || e)))); downloads(ses);
  /* copying, and the camera when somebody takes a photo for the log; nothing else, and only for our own pages */
  const may = new Set(["clipboard-read", "clipboard-sanitized-write", "media", "fullscreen", "persistent-storage"]), self = u => !!u && (ours(u) || /^about:(srcdoc|blank)$/.test(u));      /* the apps are frames inside our pages */
  ses.setPermissionRequestHandler((c, p, cb, d) => cb(may.has(p) && ours(c.getURL()) && self(d.requestingUrl || c.getURL()) && !(p === "media" && (d.mediaTypes || []).includes("audio")))); ses.setPermissionCheckHandler((c, p, origin) => may.has(p) && (c ? ours(c.getURL()) : ours(origin)));
  if (MAC) powerMonitor.on("shutdown", () => { for (const w of windows()) w.left = true; });
  powerMonitor.on("resume", () => reminders.look());
  menu(); begun = true; const files = opened.splice(0); if (files.length) bring(files); else handle(process.argv, process.cwd());
});
