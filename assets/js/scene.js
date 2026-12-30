/* The landscape at the top of the home page: a lamp climbs the ascent line and lights the flask on the summit. */
(function () {
  "use strict";
  var scene = document.getElementById("scene"); if (!scene) return;
  var still = matchMedia("(prefers-reduced-motion: reduce)").matches, path = scene.querySelector(".climb"), lamps = scene.querySelectorAll("circle.lamp, circle.lamp-glow");
  if (still || !path.getPointAtLength) { scene.classList.add("lit"); return; }

  var LEN = path.getTotalLength(), TIME = 4600, t0 = 0;
  path.style.setProperty("--left", 1);
  function climb(now) {
    if (!t0) { t0 = now; scene.classList.add("going"); }
    var t = Math.min(1, (now - t0) / TIME), k = t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;      /* sets off, walks, arrives */
    var p = path.getPointAtLength(k * LEN); path.style.setProperty("--left", 1 - k);
    lamps.forEach(function (c) { c.setAttribute("cx", p.x); c.setAttribute("cy", p.y); });
    if (t < 1) requestAnimationFrame(climb); else scene.classList.add("lit");
  }
  setTimeout(function () { requestAnimationFrame(climb); }, 500);

  /* depth: the ridges move apart a little with the scroll and with the pointer */
  var layers = [[".stars", .5, 4], [".r0", .34, 7], [".r1", .26, 11], [".summit", .2, 15], [".r2", .1, 24], [".r3", 0, 36]].map(function (l) { return { el: scene.querySelector(l[0]), y: l[1], x: l[2], c: l[0] === ".summit" }; });
  var px = 0, tx = 0, raf = 0, phone = matchMedia("(max-width: 899.98px)");
  function draw() {
    raf = 0; px += (tx - px) * .09; var y = Math.min(window.scrollY, innerHeight);
    layers.forEach(function (l) { l.el.style.transform = (l.c && phone.matches ? "translateX(50%) " : "") + "translate3d(" + (-px * l.x).toFixed(2) + "px," + (y * l.y).toFixed(1) + "px,0)"; });
    if (Math.abs(tx - px) > .004) ask();
  }
  function ask() { if (!raf) raf = requestAnimationFrame(draw); }
  window.addEventListener("scroll", function () { if (window.scrollY < innerHeight * 1.1) ask(); }, { passive: true });
  if (matchMedia("(hover: hover)").matches) scene.parentNode.addEventListener("pointermove", function (e) { tx = e.clientX / innerWidth * 2 - 1; ask(); });
})();
