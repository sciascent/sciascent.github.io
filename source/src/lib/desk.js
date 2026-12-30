  /* ======================================================================== the computer app
     desktop/preload.js gives the page around everything a bridge, SuitesDesktop: {platform, host, version, bars(), ask(), share(), saved(), show(), ...}.
     The pages are the same as on a phone; what follows is what a window on a computer has instead: a strip at the top to hold
     it by, questions in windows of their own, files dropped or pasted anywhere, and where a download went. */
  if (desk) {
    if (W.top === W) D.documentElement.setAttribute("data-desk", desk.platform);
    /* Electron has no prompt(), and its confirm() can leave text fields without the keyboard */
    W.prompt = function (m, v) { var r = desk.ask("prompt", String(m == null ? "" : m), String(v == null ? "" : v), look()); return r == null ? null : r; };
    W.confirm = function (m) { return desk.ask("confirm", String(m == null ? "" : m), "", look()) === "ok"; };
    W.alert = function (m) { desk.ask("alert", String(m == null ? "" : m), "", look()); };
    var look = function () { var t = read(), k = tokens(t); return { mode: resolve(t), bg: k.raised, ink: k.ink, muted: k.muted, field: k.field, line: k.edge, accent: k.accent, g1: k.grad1, g2: k.grad2, g3: k.grad3, on: k["on-grad"] }; };

    /* pictures, links and text from outside: dropped on a window, or pasted where no text field is waiting for them. They go to Import, like a share on a phone */
    var inside = false, editable = function (e) { var t = e.target; return !!(t && t.closest && t.closest("input,textarea,select,[contenteditable]")); };
    W.addEventListener("dragstart", function () { inside = true; }, true); W.addEventListener("dragend", function () { inside = false; }, true);
    var takes = function (d) { var t = d ? [].slice.call(d.types) : []; return !inside && (t.indexOf("Files") >= 0 || t.indexOf("text/uri-list") >= 0 || t.indexOf("text/plain") >= 0); };
    W.addEventListener("dragover", function (e) { if (e.defaultPrevented || !takes(e.dataTransfer) || editable(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; });
    W.addEventListener("drop", function (e) { if (e.defaultPrevented || !takes(e.dataTransfer) || editable(e)) return; e.preventDefault(); bring(e.dataTransfer); });
    W.addEventListener("paste", function (e) { if (e.defaultPrevented || editable(e) || D.querySelector("dialog[open]")) return; var d = e.clipboardData; if (!d || (!d.files.length && !d.getData("text/plain").trim())) return; e.preventDefault(); bring(d); });
    var bring = function (d) {
      var files = [].slice.call(d.files || []), text = files.length ? "" : (d.getData("text/uri-list").split("\n").filter(function (l) { return /^https?:/.test(l); })[0] || d.getData("text/plain") || "").trim(), pics = files.filter(function (f) { return /^image\//.test(f.type); }).slice(0, 10);
      var doc = files.filter(function (f) { return !/^image\//.test(f.type) && f.size < 200000 && (/^text\//.test(f.type) || /\.(txt|md|csv|tsv|bib|ris|enw|url|json|sh|py|log|out|slurm)$/i.test(f.name)); })[0];
      if (!pics.length && !doc && !text) { notice("SciAscent can take pictures, links and text. Structures can be dropped on the Viewer."); return; }
      Promise.all(pics.map(function (f) { return f.arrayBuffer().then(function (b) { return { name: f.name, type: f.type, data: new Uint8Array(b) }; }); }).concat(doc ? [doc.text()] : [])).then(function (r) {
        var t = doc ? r.pop() : text, m = /^\[InternetShortcut\][\s\S]*?^URL=(.+)$/mi.exec(t); if (m) t = m[1].trim();
        return desk.share({ text: t, subject: doc && !m ? doc.name : "", files: r });
      }).then(function (id) { if (id) top_().location.assign("control-center.html#import-" + id); else notice("That could not be read"); }).catch(function () { notice("That could not be read"); });
    };
    var top_ = function () { try { if (W.top.document) return W.top; } catch (e) { /* framed elsewhere */ } return W; };

    if (W.top === W) {
      desk.saved(function (x) { W.SuiteKit.notice(x.ok ? "Saved " + x.name : "Could not save " + x.name, null, x.ok ? "ok" : "", x.ok ? { label: "Show", run: function () { desk.show(x.id); } } : null); });
      /* the window is closing: what still has to be written down gets a few seconds */
      var last = [function () { return W.SuiteStore ? W.SuiteStore.settled() : null; }]; W.SuiteDesk = { leaving: function (f) { last.push(f); } };
      desk.leaving(function () { return last.reduce(function (p, f) { return p.then(f).catch(function () { /* the next one still gets its turn */ }); }, Promise.resolve()); });
      var strip = function () {
        if (D.getElementById("deskBar")) return;
        var b = D.createElement("div"); b.id = "deskBar"; b.innerHTML = '<button type="button" data-db="back" aria-label="Back" title="Back (Alt+Left)"><i class="i i-left"></i></button><span class="db-t"></span><button type="button" data-db="sync" class="db-s" hidden></button>';
        D.body.insertBefore(b, D.body.firstChild);
        var name = b.querySelector(".db-t"), say = function () { name.textContent = D.title || "SciAscent"; b.querySelector("[data-db=back]").disabled = !desk.canGoBack(); }; say();
        new MutationObserver(say).observe(D.querySelector("title") || D.head, { childList: true, subtree: true, characterData: true }); W.addEventListener("hashchange", say); W.addEventListener("pageshow", say);
        b.addEventListener("click", function (e) { var x = e.target.closest("[data-db]"); if (!x) return; if (x.dataset.db === "back") desk.back(); else if (/control-center\.html$/.test(location.pathname)) location.hash = "#backup"; else location.assign("control-center.html#backup"); });
        /* are the devices the same? */
        var st = b.querySelector(".db-s"), light = function () {
          var s = W.SuiteGitHub && W.SuiteGitHub.state(); if (!s || !s.sync.on) { st.hidden = true; return; }
          var bad = s.sync.err || s.err, at = +s.sync.at || 0, m = Math.round((Date.now() - at) / 6e4); st.hidden = false; st.className = "db-s" + (bad ? " bad" : "");
          st.textContent = bad ? "Sync needs you" : !at ? "Syncing" : m < 2 ? "In step" : m < 60 ? "In step, " + m + " min ago" : m < 1440 ? "In step, " + Math.round(m / 60) + " h ago" : "Last in step " + Math.round(m / 1440) + " d ago"; st.title = bad ? bad.msg : "Your devices, through GitHub";
        };
        light(); setInterval(light, 5000); W.addEventListener("storage", function (e) { if (e.key === "suite.github") light(); });
      };
      if (D.body) strip(); else D.addEventListener("DOMContentLoaded", strip);
    }
  }
