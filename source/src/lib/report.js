  /* ======================================================================== report.js: telling the maker about a problem
     SuiteLink.report({app})  the form: Settings in Main opens it, and holding the Apps button of a suite. What is written goes to the relay
                              (relay/worker.js), which opens an issue in a private repository, so nobody needs an account and the app
                              holds no key. It is sent when somebody presses Send and never by itself, and the form shows all of it.

     Part of suite-link.js, so every page and every app inside one also notes the errors of its scripts, for the details of a report. They
     stay on this device ("privacy.faults", the last three of a day), without what is in quotation marks, because that can be something
     a person wrote. What was typed and not sent yet is in "privacy.report". Neither is ever in a backup. build.py writes in the version
     and the address of the relay. It has a scope of its own, because suite-link.js has names of its own. */
  var report = (function () {
  var RELAY = "__REPORT_URL__", VERSION = "__VERSION__", FAULTS = "privacy.faults", DRAFT = "privacy.report";
  var put = function (k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* full or blocked: it goes without */ } };

  /* ---------------------------------------------------------------- errors of the scripts */
  var hush = function (t) { return S(t).replace(/"[^"]*"|`[^`]*`|“[^”]*”/g, "\"…\"").replace(/'([^']*)'/g, function (m, x) { return /^[\w$.-]{1,30}$/.test(x) ? m : "'…'"; }).replace(/\b[a-z]+:\/\/([^\s/]+)\S*/gi, "$1").replace(/\s+/g, " ").trim().slice(0, 200); };
  var steps = function (t) { return S(t).split("\n").map(function (l) { var m = /([\w-]+\.(?:html|js)|srcdoc)[^:\s)]*:(\d+):(\d+)/.exec(l), f = /^\s*(?:at\s+)?([\w$.]+)[ @]/.exec(l); return m ? (f && f[1] !== "at" ? f[1] + " " : "") + m[1] + ":" + m[2] + ":" + m[3] : ""; }).filter(Boolean).slice(0, 3); };
  function fault(e, msg, at) {
    try {
      if (e && (e.blocked || e.name === "AbortError") || /ResizeObserver loop/.test(msg)) return;          /* an offline switch, a search that was replaced, and one that means nothing */
      var t = hush((e && e.name && msg.indexOf(e.name) < 0 ? e.name + ": " : "") + msg), way = steps(e && e.stack); if (!way.length && at) way = [at]; if (!t) return;
      var L = arr(read(FAULTS)).filter(function (x) { return x && x.m !== t && Date.now() - x.t < 864e5; }); L.push({ t: Date.now(), m: t, s: way, p: clip(D.title, 40) }); put(FAULTS, L.slice(-3));
    } catch (x) { /* an error about an error helps nobody */ }
  }
  W.addEventListener("error", function (e) { if (e.message) fault(e.error, S(e.message).replace(/^Uncaught /, ""), /[\w-]+\.(html|js)/.test(e.filename) ? /[\w-]+\.(html|js)/.exec(e.filename)[0] + ":" + e.lineno + ":" + e.colno : ""); });
  W.addEventListener("unhandledrejection", function (e) { var r = e.reason; fault(r, S(r && r.message || r)); });

  /* ---------------------------------------------------------------- the details */
  function system() {
    var u = navigator.userAgent, h = W.SuiteHost || {}, k = null, m; try { k = W.SuitesDesktop || W.top.SuitesDesktop || null; } catch (e) { /* framed elsewhere */ }
    var v = (m = /Chrom(?:e|ium)\/(\d+)/.exec(u)) ? ", Chromium " + m[1] : (m = /Version\/([\d.]+)/.exec(u)) ? ", Safari " + m[1] : "";
    if (k) return k.platform === "darwin" ? { id: "mac", name: "Mac" + v } : k.platform === "win32" ? { id: "windows", name: "Windows" + v } : { id: "", name: "Computer" + v };
    if (h.web && h.ios) return { id: "ios", name: h.here + ((m = /OS (\d+)_(\d+)/.exec(u)) ? ", iOS " + m[1] + "." + m[2] : "") };
    if ((m = /Android ([\d.]+)/.exec(u))) return { id: h.phone ? "android" : "", name: "Android " + m[1] + v };
    return { id: "", name: "Browser" + v };
  }
  function details() {
    var T = W.SuiteTheme, look = ""; try { var c = T.read(); look = ", " + T.resolve(c) + " colours"; } catch (e) { /* its own colours */ }
    return ["SciAscent " + VERSION, system().name, "Window " + W.innerWidth + " x " + W.innerHeight + look].concat(arr(read(FAULTS)).filter(function (x) { return x && Date.now() - x.t < 864e5; }).map(function (x) {
      return "Error at " + new Date(x.t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) + (x.p ? " in " + x.p : "") + ": " + x.m + arr(x.s).map(function (l) { return "\n  " + l; }).join(""); })).join("\n");
  }

  /* ---------------------------------------------------------------- the form */
  var ASK = { problem: ["What happened?", "What you did, what you expected, and what you saw instead"], idea: ["What would help you?", "What you would like to do, and where"] };
  var WHY = { often: "Those were several reports in a few minutes. Wait a little and send it again.", full: "Too many reports arrived today. Send it again tomorrow.", down: "Reports cannot be taken just now. Send it again later.", long: "That is too long. Shorten it a little.", bad: "Something in it was not accepted. Look at the text and the address again." };
  function report(opt) {
    var was = obj(read(DRAFT)), app = (opt && opt.app) || was.app || "", kind = ASK[was.kind] ? was.kind : "problem", info = details(), busy = false;
    var places = [["", "Main"]].concat(ORDER.filter(function (a) { return mine(a) || a.id === app; }).map(function (a) { return [a.id, a.name]; }), [["other", "Somewhere else"]]);
    var d = dialog("lk-report", '<div class="lk-h"><div><b>Report a problem</b><small>It goes to a private list of the maker of SciAscent</small></div><button type="button" class="lk-x" data-lx aria-label="Close">' + ico("x") + "</button></div>" +
      '<form class="lk-f" novalidate><div class="lk-k" role="group" aria-label="Kind"><button type="button" data-k="problem" style="--c:var(--t-red)">Problem</button><button type="button" data-k="idea" style="--c:var(--t-violet)">Idea</button></div>' +
      '<label><span data-q></span><textarea data-f="text" maxlength="4000">' + esc(was.text || "") + "</textarea></label>" +
      '<label>Where<select data-f="app">' + places.map(function (p) { return '<option value="' + p[0] + '"' + (p[0] === app ? " selected" : "") + ">" + esc(p[1]) + "</option>"; }).join("") + "</select></label>" +
      '<label>Your email, if you would like an answer<input data-f="email" type="email" maxlength="120" value="' + esc(was.email || "") + '" placeholder="optional" autocomplete="email" autocapitalize="off" spellcheck="false"></label>' +
      '<label class="lk-tick"><span><b>Add these details</b></span><input type="checkbox" data-f="more" checked></label><pre class="lk-pre" data-pre tabindex="0" aria-label="Details"></pre>' +
      '<p class="lk-e">Nothing else is sent. Leave out results that are not published yet.</p><p class="lk-e lk-bad" role="alert" data-e hidden></p>' +
      '<div class="lk-r"><button type="button" class="btn ghost" data-copy hidden style="padding:11px 16px;margin-right:auto">Copy the text</button><button type="button" class="btn ghost" data-lx style="padding:11px 16px">Cancel</button><button type="submit" class="btn primary" style="padding:11px 20px;min-height:46px">Send</button></div></form>');
    var el = function (s) { return d.querySelector(s); }, f = function (n) { return el('[data-f="' + n + '"]'); }, bad = el("[data-e]"), go = el("[type=submit]");
    var name = function () { var s = f("app"); return s.value === "other" ? "" : s.options[s.selectedIndex].text; };
    var whole = function () { return ["SciAscent, " + (kind === "idea" ? "an idea" : "a problem") + (name() ? ": " + name() : ""), f("text").value.trim(), f("more").checked ? info : ""].filter(Boolean).join("\n\n"); };
    function paint() {
      [].forEach.call(d.querySelectorAll("[data-k]"), function (b) { b.setAttribute("aria-pressed", String(b.dataset.k === kind)); });
      el("[data-q]").textContent = ASK[kind][0]; f("text").placeholder = ASK[kind][1]; el("[data-pre]").textContent = info; el("[data-pre]").hidden = !f("more").checked;
    }
    function keep() { put(DRAFT, f("text").value.trim() ? { kind: kind, app: f("app").value, text: f("text").value, email: f("email").value.trim() } : null); }
    function stop(t, copyToo) { bad.textContent = t; bad.hidden = !t; el("[data-copy]").hidden = !copyToo; if (t) bad.scrollIntoView({ block: "nearest" }); }
    paint();
    d.addEventListener("click", function (e) { var b = e.target.closest("[data-k]"); if (b) { kind = b.dataset.k; paint(); keep(); } else if (e.target.closest("[data-copy]")) copy(whole(), "Copied"); });
    d.addEventListener("input", function () { paint(); keep(); });
    el("form").addEventListener("submit", function (e) {
      e.preventDefault(); if (busy) return; var t = f("text").value.trim(), m = f("email"), sys = system();
      if (t.length < 10) { stop("Write a few words first."); f("text").focus(); return; }
      if (m.value.trim() && !m.checkValidity()) { stop("The email address does not look right."); m.focus(); return; }
      stop(""); busy = true; go.disabled = true; go.textContent = "Sending"; keep();
      var C = W.AbortController ? new AbortController() : null, late = setTimeout(function () { if (C) C.abort(); }, 25000), done = function () { clearTimeout(late); busy = false; go.disabled = false; go.textContent = "Send"; };
      fetch(RELAY, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit", referrerPolicy: "no-referrer", signal: C ? C.signal : undefined,
        body: JSON.stringify({ kind: kind, app: name(), text: t, email: m.value.trim(), details: f("more").checked ? info : "", platform: f("more").checked ? sys.id : "" }) })
        .then(function (r) { return r.json().catch(function () { return {}; }); })
        .then(function (j) {
          done(); if (!j || !j.ok) { stop((WHY[j && j.error] || WHY.down) + " What you wrote stays here.", true); return; }
          put(DRAFT, null); put(FAULTS, null); d.close(); say("Sent" + (j.number ? ", as number " + j.number : "") + ". Thank you");
        }, function (x) { done(); stop((x && x.blocked ? S(x.message).replace(/no lookups leave/, "nothing leaves") : "No connection.") + " What you wrote stays here.", true); });
    });
    if (W.matchMedia && W.matchMedia("(hover:hover) and (pointer:fine)").matches) f("text").focus({ preventScroll: true }); else el("[data-lx]").focus({ preventScroll: true });
    return d;
  }
  return report;
  })();
