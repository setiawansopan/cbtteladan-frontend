"use strict";
// Jembatan sempit untuk jendela pendeteksi tersembunyi (detector.html).
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("cbtDetector", {
  ready: (ok) => ipcRenderer.send("detector-ready", !!ok),
  onAnalyze: (handler) =>
    ipcRenderer.on("detector-analyze", (_event, id, frames) => handler(id, frames)),
  sendResult: (id, result) => ipcRenderer.send("detector-result", id, result),
});
