  /* ======================================================================== motion.js: a new screen is there at once, and only settles in
     SuiteMotion.show(el)    el goes from .6 to full strength in less than a tenth of a second
     The screen that is left is gone in the same frame, nothing slides, and no script ever waits for this: a tap is answered by the next
     picture the device draws. Before (5.6.0) the old one faded first and pages were carried over by the browser, and every switch took
     100 to 300 ms longer on a slow processor. Nothing fades on a device that asks for less motion. */
  W.SuiteMotion = (function () {
    var root = D.documentElement, calm = function () { return !root.animate || !!(W.matchMedia && W.matchMedia("(prefers-reduced-motion:reduce)").matches); };
    function show(el) { if (!el || calm()) return null; if (el._mo) el._mo.cancel(); return el._mo = el.animate([{ opacity: .6 }, { opacity: 1 }], { duration: 90, easing: "cubic-bezier(.05,.8,.3,1)" }); }

    /* A ring around what has the focus is for the keyboard. After a finger or a mouse there is none, also not on what a script puts the focus on (the first button of a sheet) */
    var mark = function (on) { if (on !== root.hasAttribute("data-touch")) root.toggleAttribute("data-touch", on); };
    mark(!!(W.matchMedia && W.matchMedia("(pointer:coarse)").matches));
    D.addEventListener("pointerdown", function () { mark(true); }, { capture: true, passive: true });
    D.addEventListener("keydown", function (e) { if (/^(Tab|Arrow|Enter| |Home|End|Page)/.test(e.key) && !(e.target.closest && e.target.closest("input:not([type=checkbox]):not([type=radio]):not([type=range]),textarea,[contenteditable]") && e.key !== "Tab")) mark(false); }, true);
    return { show: show, calm: calm };
  })();
