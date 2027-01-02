/* The bridge between the pages and main.js: window.SuitesDesktop, only for the page around everything. The apps inside it reach it as window.top.SuitesDesktop. */
"use strict";
const { contextBridge, ipcRenderer } = require("electron");
if (location.protocol === "app:" && window.top === window) {
  const info = ipcRenderer.sendSync("desk:info") || {}, str = v => String(v == null ? "" : v);
  contextBridge.exposeInMainWorld("SuitesDesktop", {
    platform: info.platform || "", arch: info.arch || "", host: info.host || "", version: info.version || "",
    bars: (bg, ink, mode) => ipcRenderer.send("desk:bars", { bg: str(bg), ink: str(ink), mode: str(mode) }),
    ask: (kind, text, value, look) => ipcRenderer.sendSync("desk:ask", { kind: str(kind), text: str(text).slice(0, 4000), value: str(value), look }),
    share: x => ipcRenderer.invoke("desk:share", x),
    back: () => ipcRenderer.send("desk:back"), canGoBack: () => ipcRenderer.sendSync("desk:canBack"),
    folder: () => ipcRenderer.send("desk:folder"), show: id => ipcRenderer.send("desk:show", str(id)),
    remind: list => ipcRenderer.send("desk:remind", JSON.parse(JSON.stringify(list || []))),
    saved: f => { ipcRenderer.on("desk:saved", (e, x) => f(x)); },
    leaving: f => { ipcRenderer.on("desk:leaving", async () => { try { await f(); } catch (e) { /* it closes all the same */ } ipcRenderer.send("desk:left"); }); }
  });
}
