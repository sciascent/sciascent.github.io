/* On every page: the bar at the top, the colours, copy buttons. */
(function () {
  "use strict";
  var D = document, root = D.documentElement, T = window.SiteTheme;
  var $ = function (s, b) { return (b || D).querySelector(s); }, $$ = function (s, b) { return Array.prototype.slice.call((b || D).querySelectorAll(s)); };

  /* the mark in the bar is climbed as the page is read */
  var bar = $(".topbar"), climb = $(".topbar .climb"), wait = false;
  function scrolled() {
    wait = false;
    var y = window.scrollY, all = root.scrollHeight - innerHeight;
    if (bar) bar.classList.toggle("on", y > 24);
    if (climb) climb.style.setProperty("--left", all > 60 ? Math.max(0, 1 - y / all).toFixed(4) : 0);
  }
  window.addEventListener("scroll", function () { if (!wait) { wait = true; requestAnimationFrame(scrolled); } }, { passive: true });
  window.addEventListener("resize", scrolled); scrolled();

  /* colours: every group of swatches and of light and dark on the page */
  $$("[data-swatches]").forEach(function (box) {
    Object.keys(T.all).forEach(function (k) {
      var p = T.all[k], b = D.createElement("button"); b.type = "button"; b.dataset.palette = k;
      b.title = p.name + (p.note ? ", " + p.note : ""); b.setAttribute("aria-label", b.title);
      ["a", "b", "c"].forEach(function (v, i) { b.style.setProperty("--" + v, p.dark["grad" + (i + 1)]); });
      box.appendChild(b);
    });
    box.addEventListener("click", function (e) { var b = e.target.closest("button"); if (b) T.set({ palette: b.dataset.palette }); });
  });
  $$("[data-modes]").forEach(function (box) {
    [["dark", "Dark"], ["light", "Light"], ["system", "Device"]].forEach(function (m) { var b = D.createElement("button"); b.type = "button"; b.dataset.mode = m[0]; b.textContent = m[1]; box.appendChild(b); });
    box.addEventListener("click", function (e) { var b = e.target.closest("button"); if (b) T.set({ mode: b.dataset.mode }); });
  });
  T.on(function (t) {
    $$("[data-swatches] button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.palette === t.palette)); });
    $$("[data-modes] button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.mode === t.mode)); });
  });
  var lookBtn = $("#look-btn"), look = $("#look");
  if (lookBtn && look) {
    var open = function (on) { look.hidden = !on; lookBtn.setAttribute("aria-expanded", String(on)); };
    lookBtn.addEventListener("click", function () { open(look.hidden); });
    D.addEventListener("click", function (e) { if (!look.hidden && !e.target.closest(".look")) open(false); });
    D.addEventListener("keydown", function (e) { if (e.key === "Escape" && !look.hidden) { open(false); lookBtn.focus(); } });
    window.addEventListener("blur", function () { if (D.activeElement && D.activeElement.tagName === "IFRAME") open(false); });
  }

  /* copy buttons */
  window.copyText = function (text, btn) {
    var was = btn.textContent, say = function (t) { btn.textContent = t; setTimeout(function () { btn.textContent = was; }, 1600); };
    if (!navigator.clipboard) { say("Select it by hand"); return; }
    navigator.clipboard.writeText(text).then(function () { say("Copied"); }, function () { say("Select it by hand"); });
  };
  D.addEventListener("click", function (e) { var b = e.target.closest("[data-copy]"); if (b) window.copyText(b.dataset.copy, b); });

  /* the button of this device stands out. An iPad says that it is a Mac, but no Mac has a touch screen */
  var ua = navigator.userAgent, os = /Android/i.test(ua) ? "android" : /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? "ios" : /Windows/i.test(ua) ? "windows" : /Macintosh/.test(ua) ? "mac" : "";
  $$('#installs [data-get="' + os + '"]').forEach(function (a) { a.classList.add("btn-main"); });

  /* a download: the browser gets the file, and this window shows what to do with it */
  var box = D.getElementById("get-box");
  if (box && box.showModal) {
    if (os === "android") box.classList.add("on-phone");
    D.addEventListener("click", function (e) {
      var a = e.target.closest("[data-get]"); if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return; var k = a.dataset.get;
      if (k === "ios") { if (os === "ios") return; e.preventDefault(); }          /* on the device itself: the page that installs it, with its own steps */
      $$("[data-for]", box).forEach(function (s) { s.hidden = s.dataset.for !== k; }); $$("[data-not]", box).forEach(function (s) { s.hidden = s.dataset.not === k; });
      if (!box.open) box.showModal(); box.scrollTop = 0;
    });
    box.addEventListener("click", function (e) { if (e.target === box) box.close(); });
  }
})();
