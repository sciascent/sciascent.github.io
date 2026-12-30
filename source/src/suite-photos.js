/* SciAscent: photos for the research log (gels, whiteboards, plates, notebook pages).

   A log entry holds only the photos' ids: entry.photos = ["p..."]. The pictures live in IndexedDB ("suite-photos"),
   shared by the log and Main, so the text of the log stays small and quick to back up. Each picture is
   made smaller on the way in (long side SIDE, JPEG), which also drops the place and camera written in the file.

   Backups: a photo never changes, so each one is written once to a file of its own (DATE_photos_ID.json) next to the
   other automatic backups, encrypted like them if a passphrase is set. A photo that is missing here (the log was
   restored on a new phone, say) is looked for there.

     SuitePhotos.add(file)              -> id
     SuitePhotos.strip(ids)             HTML for a row of small pictures; call paint(element) after it is in the page
     SuitePhotos.field(element, ids)    the photo part of a form: {ids(), done(saved)}
     SuitePhotos.view(ids, start)       full screen, with zoom
     SuitePhotos.tidy(used)             forgets pictures no entry has
     SuitePhotos.pack(ids) / unpack(list)   for the one-file backup */
(function () {
  "use strict";
  const DB = "suite-photos", SIDE = 2000, THUMB = 360, MAX = 12, HOUR = 36e5;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  const isId = s => typeof s === "string" && /^p[a-z0-9]{6,40}$/.test(s);
  const clean = l => Array.isArray(l) ? [...new Set(l.filter(isId))].slice(0, 60) : [];
  const read = k => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } };

  /* ---------------------------------------------------------------- the store */
  let opening = null;
  function open() {
    if (!opening) opening = new Promise((ok, no) => {
      if (!window.indexedDB) { no(new Error("This browser cannot keep pictures")); return; }
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore("p", { keyPath: "id" });
      r.onerror = () => { opening = null; no(r.error); };
      r.onsuccess = () => { const d = r.result; d.onversionchange = d.onclose = () => { try { d.close(); } catch (e) { /* closed */ } opening = null; }; ok(d); };
    });
    return opening;
  }
  async function tx(mode, fn) {
    const d = await open();
    return new Promise((ok, no) => {
      const t = d.transaction("p", mode); let out; const q = fn(t.objectStore("p")); if (q) q.onsuccess = () => { out = q.result; };
      t.oncomplete = () => ok(out); t.onabort = t.onerror = () => no(t.error && t.error.name === "QuotaExceededError" ? new Error("There is no room left on this device for pictures") : t.error || new Error("Could not keep the picture"));
    });
  }
  const has = id => tx("readonly", s => s.getKey(id)).then(k => k != null, () => false);

  /* ---------------------------------------------------------------- making a picture fit */
  function decode(blob) {
    return new Promise((ok, no) => {
      const u = URL.createObjectURL(blob), im = new Image();
      im.onload = () => { URL.revokeObjectURL(u); im.naturalWidth ? ok(im) : no(new Error("That file is not a picture")); };
      im.onerror = () => { URL.revokeObjectURL(u); no(new Error(/hei[cf]/i.test(blob.type + (blob.name || "")) ? "This picture format (HEIC) cannot be read here; save it as JPEG first" : "That file is not a picture")); };
      im.src = u;
    });
  }
  function scaled(im, side, q) {
    const k = Math.min(1, side / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement("canvas"); c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = "high"; g.drawImage(im, 0, 0, c.width, c.height);
    return new Promise((ok, no) => c.toBlob(b => { const r = b && { blob: b, w: c.width, h: c.height }; c.width = c.height = 0; r ? ok(r) : no(new Error("Could not read that picture")); }, "image/jpeg", q));
  }
  /* everything is being erased, here or in another window: until the pages have reloaded, a picture still on screen must not be fetched back from its backup */
  let erased = 0; const erase = () => { erased = Date.now() + 8000; };
  window.addEventListener("storage", e => { if (e.key === null) erase(); });
  async function put(big, small, extra) {
    if (Date.now() < erased) throw new Error("Everything was just erased");
    const x = Object.assign({ id: "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), added: Date.now(), saved: false }, extra, { blob: big.blob, w: big.w, h: big.h, bytes: big.blob.size, thumb: small.blob });
    await tx("readwrite", s => s.put(x)); return x;
  }
  async function add(file) {
    const im = await decode(file), x = await put(await scaled(im, SIDE, .85), await scaled(im, THUMB, .78));
    save(x).catch(() => {}); return x.id;
  }

  /* ---------------------------------------------------------------- one backup file each, written once */
  const wanted = () => { const s = read("suite.lab-notebook.backup"), c = read("controlcenter.v1"); return (s && typeof s === "object" ? s.on !== false : window.SuiteHost.app) || !!(c && c.auto); };
  const b64 = async blob => { const a = new Uint8Array(await blob.arrayBuffer()); let s = ""; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = (s, type) => { const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return new Blob([a], { type }); };
  const packed = async x => ({ id: x.id, w: x.w, h: x.h, added: x.added, data: await b64(x.blob) });
  const doc = p => ({ format: "suite-backup", version: 1, suite: "photos", suiteTitle: "Photos", app: p.id, label: "Photo", saved: new Date().toISOString(), json: { photo: p }, text: {} });
  let server = null;
  async function save(x) {
    if (!wanted() || server === false) return false;
    let p = doc(await packed(x)); const L = window.SuiteLock; if (L && L.enabled()) p = await L.seal(p);
    let r; try { r = await fetch("/api/backup/save", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ suite: "photos", app: x.id, tag: "", payload: p }) }); } catch (e) { server = false; return false; }
    if (r.status === 404 || r.status === 405 || r.status === 501) { server = false; return false; }      /* a site without the backup server */
    const j = await r.json().catch(() => ({})); if (!r.ok || !j.ok) throw new Error(j.error || "HTTP " + r.status);
    x.saved = true; await tx("readwrite", s => s.put(x)); return true;
  }
  /* what an earlier try missed; one at a time */
  let syncing = false;
  async function sync() {
    if (syncing || !wanted()) return; syncing = true;
    try { for (const id of await tx("readonly", s => s.getAllKeys())) { const x = await tx("readonly", s => s.get(id)); if (x && !x.saved) { server = null; if (!await save(x)) break; } } } catch (e) { /* next time */ } finally { syncing = false; }
  }
  const looked = new Map();
  /* or on GitHub, if this device is kept the same as another one (suite-github.js, in the page around this one) */
  const away = async id => { try { const g = window.SuiteGitHub || (window.top && window.top.SuiteGitHub); return !!g && await g.part("photos", id); } catch (e) { return false; } };
  /* one photo as its backup file */
  const file = async id => { const x = await tx("readonly", s => s.get(id)); return x ? { name: new Date(x.added || Date.now()).toISOString().slice(0, 10) + "_photos_" + id + ".json", payload: doc(await packed(x)) } : null; };
  /* a photo that should be here but is not */
  function fetchBack(id) {
    if (Date.now() < erased) return Promise.resolve(null);
    if (!looked.has(id)) looked.set(id, (async () => {
      const r = await fetch("/api/backup/list?suite=photos&app=" + encodeURIComponent(id), { cache: "no-store" }), j = r.ok ? await r.json() : {}, f = (j.files || [])[0]; if (!f) return null;
      let d = await (await fetch("/" + encodeURIComponent(f.file), { cache: "no-store" })).json();
      if (d && d.format === "suite-backup-sealed") { const L = window.SuiteLock; if (!L || L.id() !== (d.key || {}).id) return null; d = await L.open(d); }      /* never asks for a passphrase here */
      const p = d && d.json && d.json.photo; if (!p || p.id !== id) return null;
      await unpack([p], true); return tx("readonly", s => s.get(id));
    })().catch(() => null).then(async x => { if (!x && await away(id)) x = await tx("readonly", s => s.get(id)).catch(() => null); if (!x) setTimeout(() => looked.delete(id), 6e4); return x; }));
    return looked.get(id);
  }
  async function get(id) { if (!isId(id)) return null; let x = null; try { x = await tx("readonly", s => s.get(id)); } catch (e) { return null; } return x || fetchBack(id); }

  async function pack(ids) { const out = []; for (const id of ids) { const x = await get(id); if (x) out.push(await packed(x)); } return out; }
  async function unpack(list, saved) {
    let n = 0;
    for (const p of Array.isArray(list) ? list : []) {
      if (!p || !isId(p.id) || typeof p.data !== "string" || await has(p.id)) continue;
      try { const blob = unb64(p.data, "image/jpeg"), im = await decode(blob); await put({ blob, w: im.naturalWidth, h: im.naturalHeight }, await scaled(im, THUMB, .78), { id: p.id, added: +p.added || Date.now(), saved: !!saved }); n++; } catch (e) { /* a damaged one: the others still count */ }
    }
    if (n) { looked.clear(); if (!saved) sync(); } return n;
  }
  const remove = ids => ids.length ? tx("readwrite", s => { ids.forEach(id => { s.delete(id); forget(id); }); }).catch(() => {}) : Promise.resolve();
  /* used: every id the log still has. Young pictures stay, they may belong to a form that is open somewhere */
  async function tidy(used) {
    try { const keep = new Set(used), old = await tx("readonly", s => s.getAll()); await remove(old.filter(x => !keep.has(x.id) && Date.now() - x.added > 24 * HOUR).map(x => x.id)); } catch (e) { /* next time */ }
  }
  async function stats() { const out = { n: 0, bytes: 0, saved: 0 }; try { (await tx("readonly", s => s.getAll())).forEach(x => { out.n++; out.bytes += x.bytes || 0; if (x.saved) out.saved++; }); } catch (e) { /* none */ } return out; }

  /* ---------------------------------------------------------------- showing them */
  const urls = new Map();
  function forget(id) { for (const k of [id, "t" + id]) if (urls.has(k)) { URL.revokeObjectURL(urls.get(k)); urls.delete(k); } }
  async function url(id, small) {
    const k = (small ? "t" : "") + id; if (urls.has(k)) return urls.get(k); const x = await get(id); if (!x) return "";
    if (!small) for (const [o, u] of [...urls]) if (o[0] === "p" && urls.size > 90) { URL.revokeObjectURL(u); urls.delete(o); }
    const u = URL.createObjectURL(small ? x.thumb || x.blob : x.blob); urls.set(k, u); return u;
  }
  const strip = (ids, n) => { ids = clean(ids); if (!ids.length) return ""; const m = n || 4, more = ids.length - m;
    return '<div class="ph-strip" data-phs="' + ids.join(" ") + '">' + ids.slice(0, m).map((id, i) => '<button type="button" class="ph-t" data-ph="' + id + '" aria-label="Photo ' + (i + 1) + " of " + ids.length + '"><img alt="">' + (more > 0 && i === m - 1 ? "<span>+" + more + "</span>" : "") + "</button>").join("") + "</div>"; };
  function paint(root) {
    (root || document).querySelectorAll("[data-ph]:not([data-phd])").forEach(b => { b.dataset.phd = "1";
      url(b.dataset.ph, true).then(u => { const im = b.querySelector("img"); if (!im) return; if (u) { im.onload = () => b.classList.add("on"); im.src = u; } else { b.classList.add("gone"); b.title = "This photo is not on this device"; } }); });
  }
  /* those that were not here before: look once more */
  const again = root => { looked.clear(); (root || document).querySelectorAll("[data-ph].gone").forEach(b => { b.classList.remove("gone"); b.removeAttribute("title"); delete b.dataset.phd; }); paint(root); };
  document.addEventListener("click", e => { const b = e.target.closest && e.target.closest(".ph-strip [data-ph]"); if (!b) return; e.preventDefault(); e.stopPropagation(); const l = b.parentNode.dataset.phs.split(" "); view(l, l.indexOf(b.dataset.ph)); }, true);

  /* the photo part of a form */
  const touch = () => window.SuiteHost.phone || (!window.SuiteHost.desk && matchMedia("(pointer:coarse)").matches);
  /* a computer with a camera: a picture of what is held in front of it */
  function webcam() {
    return new Promise(ok => {
      const d = document.createElement("dialog"); d.className = "ph-view"; d.setAttribute("data-plain", ""); d.setAttribute("aria-label", "Take a photo"); let stream = null, got = null;
      d.innerHTML = '<div class="ph-stage"><video autoplay muted playsinline></video></div><div class="ph-bar"><span>Starting the camera</span><button type="button" data-v="close" aria-label="Close"><i class="i i-x"></i></button></div><button type="button" class="ph-shot" aria-label="Take the photo" disabled></button>';
      const v = d.querySelector("video"), say = d.querySelector(".ph-bar span"), shot = d.querySelector(".ph-shot"); document.body.appendChild(d); d.showModal();
      navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false }).then(s => { stream = s; if (!d.open) { s.getTracks().forEach(t => t.stop()); return; } v.srcObject = s; v.onloadedmetadata = () => { say.textContent = ""; shot.disabled = false; shot.focus(); }; }, () => { say.textContent = "The camera cannot be used. Another program may have it, or Windows does not allow it (Settings, Privacy, Camera)."; });
      shot.onclick = () => { const c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext("2d").drawImage(v, 0, 0); c.toBlob(b => { got = b && new File([b], "photo.jpg", { type: "image/jpeg" }); d.close(); }, "image/jpeg", .92); };
      d.querySelector("[data-v]").onclick = () => d.close(); d.onclose = () => { if (stream) stream.getTracks().forEach(t => t.stop()); d.remove(); ok(got); };
    });
  }
  const hasCam = async () => { try { return window.SuiteHost.desk && (await navigator.mediaDevices.enumerateDevices()).some(x => x.kind === "videoinput"); } catch (e) { return false; } };
  function field(box, ids) {
    const old = clean(ids), fresh = []; let list = old.slice(), busy = 0;
    box.classList.add("ph-field");
    box.innerHTML = '<div class="ph-row"></div><div class="ph-add">' + '<button type="button" data-pa="cam"' + (touch() ? "" : " hidden") + '><i class="i i-camera"></i>Take photo</button>' + '<button type="button" data-pa="pick"><i class="i i-image"></i>' + (touch() ? "From gallery" : "Add photos") + '</button></div><p class="ph-msg" role="status" hidden></p><input type="file" accept="image/*" capture="environment" hidden><input type="file" accept="image/*" multiple hidden>';
    const row = box.querySelector(".ph-row"), msg = box.querySelector(".ph-msg"), [cam, pick] = box.querySelectorAll("input");
    const say = t => { msg.textContent = t || ""; msg.hidden = !t; };
    const show = () => { row.innerHTML = list.map(id => '<div class="ph-t" data-ph="' + id + '"><img alt=""><button type="button" data-px="' + id + '" aria-label="Remove this photo"><svg viewBox="0 0 22 22" width="22" height="22" aria-hidden="true"><circle cx="11" cy="11" r="11" fill="rgba(0,0,0,.66)"/><path d="M7.600 7.600l6.800 6.800M14.400 7.600l-6.800 6.800" stroke="#fff" stroke-width="1.700" stroke-linecap="round"/></svg></button></div>').join("") + '<div class="ph-t wait"><span class="ph-spin"></span></div>'.repeat(busy); row.hidden = !list.length && !busy; paint(row); };
    async function take(files) {
      files = [...files].filter(f => f && (!f.type || /^image\//.test(f.type))); if (!files.length) { say("Those are not pictures"); return; }
      const room = MAX - list.length; if (files.length > room) say(room > 0 ? "Only the first " + room + " fit: an entry holds up to " + MAX + " photos" : "An entry holds up to " + MAX + " photos"); else say("");
      files = files.slice(0, Math.max(0, room)); busy += files.length; show();
      for (const f of files) { try { const id = await add(f); fresh.push(id); list.push(id); } catch (e) { say(e && e.message || "Could not read that picture"); } busy--; show(); }
      box.dispatchEvent(new CustomEvent("photos", { bubbles: true }));
    }
    box.onclick = e => {
      const a = e.target.closest("[data-pa]"), x = e.target.closest("[data-px]"), t = e.target.closest("[data-ph]");
      if (a && a.dataset.pa === "cam" && window.SuiteHost.desk) { webcam().then(f => { if (f) take([f]); }); return; }
      if (a) { (a.dataset.pa === "cam" ? cam : pick).click(); return; }
      if (x) { list = list.filter(id => id !== x.dataset.px); say(""); show(); box.dispatchEvent(new CustomEvent("photos", { bubbles: true })); return; }
      if (t) view(list, list.indexOf(t.dataset.ph));
    };
    cam.onchange = pick.onchange = e => { const f = [...e.target.files]; e.target.value = ""; if (f.length) take(f); };
    show(); if (!touch()) hasCam().then(y => { const b = box.querySelector("[data-pa=cam]"); if (b && y) b.hidden = false; });
    return { ids: () => list.slice(), busy: () => busy > 0, take,
      /* saved: the form was saved with ids(); otherwise it was left and nothing new is kept */
      done(saved) { const drop = saved ? fresh.filter(id => !list.includes(id)) : fresh; box.onclick = null; return remove(drop); } };
  }

  /* full screen: swipe or arrows to the next, pinch or double tap to zoom */
  let dlg = null;
  function view(ids, at) {
    ids = clean(ids); if (!ids.length) return; let i = Math.max(0, at || 0), k = 1, x = 0, y = 0;
    if (!dlg) { dlg = document.createElement("dialog"); dlg.className = "ph-view"; dlg.setAttribute("data-plain", ""); dlg.setAttribute("aria-label", "Photo"); document.body.appendChild(dlg); }
    dlg.innerHTML = '<div class="ph-stage"><img alt=""></div><div class="ph-bar"><span></span><button type="button" data-v="save" aria-label="Save to Downloads" title="Save to Downloads"><i class="i i-download"></i></button><button type="button" data-v="close" aria-label="Close"><i class="i i-x"></i></button></div>'
      + (ids.length > 1 ? '<button type="button" class="ph-n l" data-v="-1" aria-label="Previous"><i class="i i-left"></i></button><button type="button" class="ph-n r" data-v="1" aria-label="Next"><i class="i i-right"></i></button>' : "");
    const st = dlg.querySelector(".ph-stage"), im = st.querySelector("img"), P = new Map();
    const lay = smooth => { im.style.transition = smooth ? "transform .22s" : "none"; im.style.transform = "translate(" + x + "px," + y + "px) scale(" + k + ")"; };
    const fit = () => { const w = st.clientWidth, h = st.clientHeight, X = Math.max(0, (im.clientWidth * k - w) / 2), Y = Math.max(0, (im.clientHeight * k - h) / 2); x = Math.max(-X, Math.min(X, x)); y = Math.max(-Y, Math.min(Y, y)); };
    const go = n => { i = (n + ids.length) % ids.length; k = 1; x = y = 0; lay(); im.classList.remove("on"); dlg.querySelector(".ph-bar span").textContent = ids.length > 1 ? i + 1 + " of " + ids.length : ""; const id = ids[i];
      url(id).then(u => { if (ids[i] !== id) return; if (u) { im.onload = () => im.classList.add("on"); im.src = u; } else dlg.querySelector(".ph-bar span").textContent = "This photo is not on this device"; }); };
    const zoom = (n, cx, cy) => { const r = st.getBoundingClientRect(), a = cx - r.left - r.width / 2, b = cy - r.top - r.height / 2; n = Math.max(1, Math.min(8, n)); x = a - (a - x) * n / k; y = b - (b - y) * n / k; k = n; fit(); };
    let far = 0, last = 0, gap = 0;
    st.onpointerdown = e => { P.set(e.pointerId, [e.clientX, e.clientY]); st.setPointerCapture(e.pointerId); far = P.size > 1 ? 99 : 0; const [a, b] = [...P.values()]; gap = b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0; };
    st.onpointermove = e => { const o = P.get(e.pointerId); if (!o) return; const dx = e.clientX - o[0], dy = e.clientY - o[1]; P.set(e.pointerId, [e.clientX, e.clientY]); far += Math.hypot(dx, dy);
      if (P.size > 1) { const [a, b] = [...P.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap) zoom(k * d / gap, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); gap = d; } else { x += dx; if (k > 1) { y += dy; fit(); } } lay(); };
    st.onpointerup = st.onpointercancel = e => { if (!P.delete(e.pointerId) || P.size) return; const now = performance.now();
      if (k === 1 && ids.length > 1 && Math.abs(x) > 60 && e.type === "pointerup") { go(i + (x < 0 ? 1 : -1)); return; }
      if (far < 8 && e.type === "pointerup") { if (now - last < 320) { zoom(k > 1 ? 1 : 2.6, e.clientX, e.clientY); last = 0; } else last = now; }
      if (k === 1) x = y = 0; lay(true); };
    st.onwheel = e => { e.preventDefault(); zoom(k * Math.exp(-e.deltaY * .002), e.clientX, e.clientY); lay(); };
    dlg.onclick = async e => { const b = e.target.closest("[data-v]"); if (!b) return; const v = b.dataset.v; if (v === "close") dlg.close(); else if (v === "save") { const q = await get(ids[i]); if (!q) return; const a = document.createElement("a"), u = URL.createObjectURL(q.blob); a.href = u; a.download = "sciascent-photo-" + new Date(q.added).toISOString().slice(0, 10) + "-" + ids[i].slice(-4) + ".jpg"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 10000); } else go(i + +v); };
    dlg.onkeydown = e => { if (e.key === "ArrowRight" && ids.length > 1) go(i + 1); else if (e.key === "ArrowLeft" && ids.length > 1) go(i - 1); };
    dlg.onclose = () => { im.removeAttribute("src"); };
    if (!dlg.open) dlg.showModal(); go(i);
  }

  const css = document.createElement("style"); css.textContent = `
.ph-view video{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000}
.ph-shot{position:absolute;left:50%;bottom:26px;width:66px;height:66px;margin-left:-33px;border-radius:50%;border:4px solid #fff;background:rgba(255,255,255,.35);cursor:pointer}.ph-shot:hover{background:rgba(255,255,255,.7)}.ph-shot:disabled{opacity:.3}
.ph-strip,.ph-row{display:flex;gap:6px;flex-wrap:wrap}.ph-strip{margin-top:8px}
.ph-t{position:relative;width:74px;height:74px;padding:0;border:0;border-radius:12px;overflow:hidden;background:var(--t-field,#15161c);flex:none;cursor:pointer;display:grid;place-items:center}
.ph-t img{width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .25s;display:block}.ph-t.on img{opacity:1}
.ph-t > span:not(.ph-spin){position:absolute;inset:0;display:grid;place-items:center;background:rgba(0,0,0,.55);color:#fff;font-weight:600}
.ph-t.gone{opacity:.5}.ph-t.gone::after{content:"?";color:var(--t-muted,#999);position:absolute}
.ph-t > button{position:absolute;top:0;right:0;width:36px;height:36px;padding:0 0 8px 8px;border:0;background:none;display:grid;place-items:center;cursor:pointer}
.ph-field{display:flex;flex-direction:column;gap:8px}.ph-row[hidden]{display:none}
.ph-add{display:flex;gap:8px;flex-wrap:wrap}.ph-add button{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:8px 14px;border:0;border-radius:12px;background:var(--t-field,#15161c);color:var(--t-ink,#eee);font-size:.9rem}
.ph-msg{margin:0;font-size:.82rem;color:var(--t-danger,#f66)}
.ph-spin{width:20px;height:20px;border-radius:50%;border:2px solid var(--t-line,#444);border-top-color:var(--t-accent,#5cf);animation:ph-r .8s linear infinite}@keyframes ph-r{to{transform:rotate(360deg)}}
dialog.ph-view{all:unset;position:fixed;inset:0;width:100vw;height:100dvh;background:#000;color:#fff;overflow:hidden;z-index:50}dialog.ph-view:not([open]){display:none}
.ph-stage{position:absolute;inset:0;display:grid;place-items:center;touch-action:none;overflow:hidden}
.ph-stage img{max-width:100%;max-height:100dvh;opacity:0;transition:opacity .2s;user-select:none;-webkit-user-drag:none;pointer-events:none}.ph-stage img.on{opacity:1}
.ph-bar{position:absolute;top:0;left:0;right:0;display:flex;align-items:center;gap:4px;padding:calc(8px + env(safe-area-inset-top,0px)) 8px 20px 18px;background:linear-gradient(rgba(0,0,0,.6),transparent);pointer-events:none}
.ph-bar span{flex:1;font-size:.9rem}.ph-view button{pointer-events:auto;width:48px;height:48px;border:0;border-radius:50%;background:none;color:#fff;display:grid;place-items:center;cursor:pointer}.ph-view .i{background-color:#fff}
.ph-n{position:absolute;top:50%;margin-top:-24px;background:rgba(0,0,0,.35)!important}.ph-n.l{left:8px}.ph-n.r{right:8px}@media (pointer:coarse){.ph-n{display:none!important}}
@media (prefers-reduced-motion:reduce){.ph-t img,.ph-stage img{transition:none!important}}`;
  document.head.appendChild(css);

  window.SuitePhotos = { file, again, isId, add, get, has, url, strip, paint, field, view, remove, erase, tidy, stats, pack, unpack, sync, clean, MAX };
  /* pictures an earlier try could not back up */
  setTimeout(sync, 6000);
})();
