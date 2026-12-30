/* The guide: which section is being read, answers that open when an address leads to them, and screenshots that open larger. */
(function () {
  "use strict";
  var D = document, links = Array.prototype.slice.call(D.querySelectorAll("#toc a")), heads = links.map(function (a) { return D.getElementById(a.hash.slice(1)); });
  function unfold() { var e = null; try { e = D.getElementById(decodeURIComponent(location.hash.slice(1))); } catch (x) { /* not an id */ } if (e && e.tagName === "DETAILS" && !e.open) { e.open = true; e.scrollIntoView(); } }
  window.addEventListener("hashchange", unfold); unfold();
  var wait = false;
  function here() {
    wait = false; var k = -1; heads.forEach(function (h, i) { if (h && h.getBoundingClientRect().top < innerHeight * .34) k = i; });
    links.forEach(function (a, i) { a.setAttribute("aria-current", String(i === k)); });
  }
  window.addEventListener("scroll", function () { if (!wait) { wait = true; requestAnimationFrame(here); } }, { passive: true }); here();
  var box = D.getElementById("lightbox"); if (!box || !box.showModal) return; var big = box.querySelector("img"), cap = box.querySelector("p");
  D.addEventListener("click", function (e) { var b = e.target.closest(".shots button, .parts button"); if (!b) return; var im = b.querySelector("img"); big.src = im.currentSrc || im.src; big.alt = cap.textContent = im.alt; box.showModal(); });
  box.querySelector("button").addEventListener("click", function () { box.close(); });
  box.addEventListener("click", function (e) { if (e.target === box) box.close(); });
})();
