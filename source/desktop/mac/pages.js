/* The pages on a Mac (the end of suite-theme.js there, put in by desktop/stage.py --mac). The three round buttons of a window are on the
   left, so the strip at the top begins beside them (they end at 78 at the most, or where the system says) and may use its right end. The names of the keys are those on a Mac. */
(function () {
  "use strict";
  var W = window, D = document; if (W.top !== W || !W.SuitesDesktop || (W.SuiteStore && W.SuiteStore.holding)) return;
  var s = D.createElement("style"); s.id = "mac-strip"; s.textContent = "html[data-desk] #deskBar{padding:0 14px 0 calc(max(78px,env(titlebar-area-x,0px)) + 6px)}"; (D.head || D.documentElement).appendChild(s);
  D.addEventListener("DOMContentLoaded", function () { var b = D.querySelector("#deskBar [data-db=back]"); if (b) b.title = "Back (\u2318[)"; });
})();
