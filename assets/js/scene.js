/* The landscape at the top of the home page: a light climbs the way up, reaches the flask on the summit and fills it. */
(function () {
  "use strict";
  var still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* The way up, as the left and the right bank at 150 places between the foot and the flask. The part that is lit always ends in a
     straight line from bank to bank, so it goes round the bends in one piece. Written by the script that draws the logo for the site. */
  var BANKS = [[39.29,81.8,55.91,81.8],[39.4,81.47,55.91,81.8],[39.86,81.34,55.91,81.8],[40.32,81.21,55.91,81.8],[40.78,81.08,55.91,81.8],[41.24,80.95,55.91,81.8],[41.7,80.83,55.91,81.8],[42.17,80.7,55.91,81.8],[42.63,80.58,55.91,81.8],[43.09,80.46,55.91,81.8],[43.56,80.35,55.91,81.8],[44.02,80.23,55.91,81.8],[44.48,80.12,55.91,81.8],[44.95,80.0,55.91,81.8],[45.41,79.89,55.91,81.8],[45.88,79.78,55.91,81.8],[46.34,79.67,55.91,81.8],[46.81,79.56,55.91,81.8],[47.28,79.45,55.91,81.8],[47.74,79.34,55.91,81.8],[48.21,79.23,55.91,81.8],[48.67,79.12,55.91,81.8],[49.14,79.02,55.91,81.8],[49.61,78.91,55.91,81.8],[50.07,78.8,55.91,81.8],[50.54,78.7,55.91,81.8],[51.01,78.59,55.91,81.8],[51.47,78.48,55.91,81.8],[51.94,78.37,55.91,81.8],[52.4,78.27,55.91,81.8],[52.87,78.16,56.12,81.73],[53.34,78.05,56.49,81.61],[53.8,77.94,56.86,81.49],[54.27,77.83,57.23,81.37],[54.73,77.71,57.6,81.25],[55.2,77.6,57.98,81.13],[55.66,77.48,58.35,81.01],[56.12,77.36,58.72,80.89],[56.59,77.24,59.09,80.76],[57.05,77.11,59.46,80.63],[57.51,76.98,59.83,80.5],[57.97,76.85,60.19,80.36],[58.43,76.71,60.56,80.22],[58.88,76.56,60.92,80.07],[59.33,76.41,61.27,79.91],[59.78,76.24,61.63,79.75],[60.23,76.07,61.98,79.58],[60.67,75.87,62.33,79.41],[61.0,75.71,62.7,79.22],[61.22,75.59,63.07,79.0],[61.39,75.5,63.44,78.76],[61.56,75.38,63.8,78.51],[61.83,75.18,64.13,78.24],[61.83,75.18,64.48,77.92],[61.83,75.18,64.8,77.57],[61.83,75.18,65.08,77.18],[61.83,75.18,65.32,76.76],[61.83,75.18,65.49,76.32],[61.83,75.18,65.61,75.86],[61.83,75.18,65.66,75.38],[61.83,75.18,65.64,74.9],[61.83,75.18,65.55,74.43],[61.83,75.18,65.4,73.98],[61.83,75.18,65.19,73.55],[61.83,75.18,64.93,73.15],[61.83,75.18,64.62,72.78],[61.83,75.18,64.27,72.46],[61.74,75.1,63.9,72.18],[61.53,74.96,63.54,71.95],[61.4,74.88,63.14,71.73],[61.17,74.76,62.75,71.54],[60.94,74.66,62.35,71.38],[60.66,74.54,61.95,71.25],[60.4,74.45,61.54,71.12],[60.11,74.35,61.14,71.0],[59.76,74.24,60.74,70.89],[59.41,74.14,60.34,70.79],[59.05,74.05,59.94,70.71],[58.7,73.96,59.54,70.63],[58.34,73.87,59.13,70.55],[57.98,73.79,58.73,70.48],[57.62,73.71,58.32,70.41],[57.26,73.64,57.92,70.35],[56.9,73.58,57.51,70.3],[56.54,73.51,57.1,70.25],[56.17,73.45,56.69,70.2],[55.7,73.36,56.3,70.16],[55.34,73.31,55.89,70.11],[54.98,73.25,55.49,70.07],[54.61,73.19,55.08,70.03],[54.18,73.13,54.68,69.99],[53.78,73.07,54.28,69.95],[53.41,73.01,53.87,69.9],[53.05,72.96,53.46,69.86],[52.58,72.89,53.07,69.83],[52.21,72.84,52.66,69.78],[51.85,72.78,52.25,69.74],[51.37,72.71,51.86,69.71],[50.9,72.64,51.48,69.67],[50.43,72.57,51.09,69.63],[49.96,72.5,50.7,69.59],[49.48,72.42,50.31,69.54],[49.01,72.35,49.92,69.5],[48.54,72.26,49.53,69.45],[48.07,72.17,49.15,69.41],[47.6,72.08,48.76,69.36],[47.13,71.98,48.37,69.3],[46.67,71.87,47.99,69.23],[46.2,71.75,47.6,69.16],[45.74,71.62,47.22,69.09],[45.29,71.46,46.84,69.01],[44.84,71.29,46.45,68.92],[44.41,71.09,46.08,68.82],[43.99,70.86,45.71,68.68],[43.6,70.58,45.45,68.56],[43.25,70.26,45.39,68.51],[42.97,69.87,45.39,68.51],[42.77,69.44,45.39,68.51],[42.66,68.98,45.39,68.51],[42.65,68.5,45.39,68.51],[42.73,68.03,45.39,68.51],[42.91,67.59,45.39,68.51],[43.15,67.17,45.47,68.41],[43.44,66.79,45.75,68.14],[43.77,66.45,46.06,67.91],[44.14,66.14,46.38,67.69],[44.53,65.87,46.71,67.47],[44.94,65.61,47.04,67.26],[45.35,65.38,47.36,67.04],[45.77,65.14,47.69,66.82],[46.18,64.9,48.0,66.59],[46.58,64.64,48.31,66.35],[46.97,64.35,48.61,66.1],[47.33,64.04,48.9,65.83],[47.51,63.86,49.19,65.52],[47.68,63.67,49.46,65.19],[47.84,63.47,49.73,64.84],[47.99,63.25,49.95,64.48],[48.16,62.97,50.15,64.11],[48.3,62.71,50.34,63.73],[48.41,62.48,50.5,63.33],[48.54,62.14,50.63,62.94],[48.62,61.89,50.75,62.52],[48.7,61.59,50.85,62.12],[48.77,61.29,50.92,61.7],[48.84,60.92,50.97,61.29],[48.87,60.65,51.01,60.87],[48.9,60.3,51.04,60.45],[48.93,59.94,51.06,60.04],[48.95,59.57,51.05,59.63]];
  var mix = function (a, b, u) { return a + (b - a) * u; }, soft = function (t) { return t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; };
  /* lights the way in `path` up to k (0 to 1); returns the middle of its front */
  function light(path, k) {
    var at = Math.max(0, Math.min(1, k)) * (BANKS.length - 1), i = Math.floor(at), a = BANKS[i], b = BANKS[Math.min(i + 1, BANKS.length - 1)], u = at - i, f = [mix(a[0], b[0], u), mix(a[1], b[1], u), mix(a[2], b[2], u), mix(a[3], b[3], u)], l = "M" + BANKS[0][0] + " " + BANKS[0][1], r = "", j;
    for (j = 1; j <= i; j++) l += "L" + BANKS[j][0] + " " + BANKS[j][1]; for (j = i; j >= 0; j--) r += "L" + BANKS[j][2] + " " + BANKS[j][3];
    path.setAttribute("d", l + "L" + f[0].toFixed(3) + " " + f[1].toFixed(3) + "L" + f[2].toFixed(3) + " " + f[3].toFixed(3) + r + "Z"); return [(f[0] + f[2]) / 2, (f[1] + f[3]) / 2];
  }
  /* the marks of the five suites are climbed once, when somebody reaches them (figures.js) */
  window.climbMark = function (mark, ms, after) {
    var path = mark.querySelector(".route"), full = path.getAttribute("d"), t0 = 0; if (still) return function () {};
    light(path, 0); return function () { setTimeout(function () { requestAnimationFrame(function step(n) { t0 = t0 || n; var t = Math.min(1, (n - t0) / ms); if (t < 1) { light(path, soft(t)); requestAnimationFrame(step); } else path.setAttribute("d", full); }); }, after); };
  };

  var scene = document.getElementById("scene"); if (!scene || still) return;
  var path = scene.querySelector(".route"), full = path.getAttribute("d"), pour = scene.querySelector("#pour path"), snow = scene.querySelector("[clip-path]"), lamps = scene.querySelectorAll("circle");
  var CLIMB = 3900, MEET = .955, POUR = 1900, TOP = 11.5, FOOT = 61.6, t0 = 0;          /* the flask starts to fill as the light touches it */
  function fill(k, n) {          /* what is under the surface; it sways less as the neck gets narrow, and lies still at the end */
    var y = mix(FOOT, TOP, k), sway = 1.25 * Math.min(1, k * 7) * Math.pow(1 - k, .8), d = "M20 90", x; for (x = 20; x <= 80; x += 2) d += "L" + x + " " + (y + Math.sin(x * .19 + n / 190) * sway + Math.sin(x * .41 - n / 260) * sway * .35).toFixed(2); pour.setAttribute("d", d + "L80 90Z");
  }
  scene.classList.add("wait"); light(path, 0); fill(0, 0);
  function go(n) {
    if (!t0) { t0 = n; scene.classList.add("going"); }
    var t = Math.min(1, (n - t0) / CLIMB), p = light(path, soft(t)), u = Math.max(0, Math.min(1, (n - t0 - CLIMB * MEET) / POUR));
    lamps.forEach(function (c) { c.setAttribute("cx", p[0]); c.setAttribute("cy", p[1]); }); if (t >= MEET) scene.classList.add("met"); fill(soft(u), n);
    if (u < 1) { requestAnimationFrame(go); return; }
    path.setAttribute("d", full); snow.removeAttribute("clip-path"); scene.classList.add("lit"); scene.classList.remove("wait", "going");          /* from here on it is the logo, in one piece */
  }
  setTimeout(function () { requestAnimationFrame(go); }, 500);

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
