/* the small window of a question (ask() in main.js) */
"use strict";
const { ipcRenderer } = require("electron");
window.addEventListener("DOMContentLoaded", () => {
  const $ = id => document.getElementById(id), v = $("v"), go = () => ipcRenderer.send("ask:done", v ? v.value : "ok"), no = () => ipcRenderer.send("ask:done", null);
  $("ok").onclick = go; if ($("no")) $("no").onclick = no; if (v) { v.focus(); v.select(); } else $("ok").focus();
  window.addEventListener("keydown", e => { if (e.key === "Escape") no(); else if (e.key === "Enter" && (v ? document.activeElement === v : document.activeElement !== $("no"))) { e.preventDefault(); go(); } });
});
