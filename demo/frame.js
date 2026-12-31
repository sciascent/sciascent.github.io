/* Inside a page of the website, the app must not move that page. Written by source/tools/web_demo.py. */
(function () {
  "use strict";
  var top = null; try { top = window.top !== window && !window.top.SuiteLink && window.top.document ? window.top : null; } catch (e) { /* framed elsewhere */ }
  /* a real finger, mouse or key, and not the tour */
  function hand(e) { if (e.isTrusted && !(top && top.demoTouring)) try { if (!localStorage.getItem("demo.touched")) localStorage.setItem("demo.touched", "1"); } catch (x) { /* storage is blocked */ } }
  window.addEventListener("pointerdown", hand, true); window.addEventListener("keydown", hand, true);
  if (!top) return;
  var focus = HTMLElement.prototype.focus, into = Element.prototype.scrollIntoView;
  HTMLElement.prototype.focus = function (o) { if (top.demoTouring) return; focus.call(this, Object.assign({ preventScroll: true }, o)); };
  Element.prototype.scrollIntoView = function (o) {
    o = o && typeof o === "object" ? o : { block: o === false ? "end" : "start" };
    var y = top.scrollY, x = top.scrollX, el = this, b = this.parentElement;
    for (; b; b = b.parentElement) if (b.scrollHeight > b.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(b).overflowY)) break;
    if (!b) { b = document.scrollingElement; if (!b || b.scrollHeight <= b.clientHeight + 1) return; }
    var r = el.getBoundingClientRect(), q = b === document.scrollingElement ? { top: 0, height: innerHeight } : b.getBoundingClientRect(), m = parseFloat(getComputedStyle(el).scrollMarginTop) || 0, d;
    if (o.block === "center") d = r.top - q.top - (q.height - r.height) / 2; else if (o.block === "end") d = r.bottom - q.top - q.height;
    else if (o.block === "nearest") d = r.top < q.top ? r.top - q.top : r.bottom > q.top + q.height ? r.bottom - q.top - q.height : 0; else d = r.top - q.top - m;
    b.scrollBy({ top: d, behavior: o.behavior || "auto" }); top.scrollTo(x, y); void into;
  };
})();
