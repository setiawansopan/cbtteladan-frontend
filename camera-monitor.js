"use strict";

/**
 * Deteksi aktivitas peserta lewat kamera, sepenuhnya di komputer ini.
 *
 * Halaman ujian (taskbar.js) mengambil beberapa gambar dari preview kamera dan
 * mengirimnya ke sini lewat IPC. Gambar diteruskan ke jendela tersembunyi
 * (detector.html) yang menjalankan model wajah kecil secara lokal, lalu dibuang.
 * Yang kembali hanya satu temuan (atau tidak ada). Tidak ada gambar yang
 * ditulis ke disk atau dikirim lewat jaringan.
 */

const { BrowserWindow, ipcMain, protocol, session } = require("electron");
const fs = require("fs");
const path = require("path");
const A = require("./camera-analysis");

const SCHEME = "cbt-local";
const PARTITION = "cbt-detector";

// Hanya berkas ini yang boleh dibaca jendela pendeteksi.
const ALLOWED = /^(detector\.html|detector\.js|camera-analysis\.js|vendor\/face-api\.js|models\/[A-Za-z0-9_.-]+)$/;
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".bin": "application/octet-stream",
};

const MAX_FRAMES = 3;
const MAX_SIDE = 640;
const READY_WAIT_MS = 15000;
const ANALYZE_TIMEOUT_MS = 20000;

let win = null;
let readyPromise = null;
let readyResolve = null;
let isReady = false;
let nextRequestId = 1;
const pending = new Map();

/** Harus dipanggil sebelum app ready. */
function registerScheme() {
  protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ]);
}

function setupSession(ses) {
  ses.protocol.handle(SCHEME, async (request) => {
    try {
      const rel = decodeURIComponent(new URL(request.url).pathname).replace(/^\/+/, "");
      if (!ALLOWED.test(rel)) return new Response("Not found", { status: 404 });
      const body = await fs.promises.readFile(path.join(__dirname, rel));
      const type = MIME[path.extname(rel)] || "application/octet-stream";
      return new Response(body, { headers: { "content-type": type } });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });

  // Jendela pendeteksi tidak boleh membuka koneksi apa pun.
  ses.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !details.url.startsWith(`${SCHEME}://`) });
  });
}

function ensureWindow() {
  if (win && !win.isDestroyed()) return readyPromise;

  const ses = session.fromPartition(PARTITION);
  setupSession(ses);

  win = new BrowserWindow({
    show: false,
    width: 320,
    height: 240,
    webPreferences: {
      session: ses,
      preload: path.join(__dirname, "detector-preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  win.on("closed", () => {
    win = null;
    readyPromise = null;
    isReady = false;
  });

  isReady = false;
  readyPromise = new Promise((resolve) => {
    readyResolve = (ok) => {
      isReady = !!ok;
      resolve(!!ok);
    };
  });
  win.loadURL(`${SCHEME}://app/detector.html`).catch(() => readyResolve && readyResolve(false));
  return readyPromise;
}

function validFrames(frames) {
  if (!Array.isArray(frames) || frames.length < 2 || frames.length > MAX_FRAMES) return false;
  return frames.every(
    (f) =>
      f &&
      Number.isInteger(f.width) &&
      Number.isInteger(f.height) &&
      f.width > 0 &&
      f.height > 0 &&
      f.width <= MAX_SIDE &&
      f.height <= MAX_SIDE &&
      f.data &&
      f.data.byteLength === f.width * f.height * 4,
  );
}

/**
 * @returns {Promise<{finding:string|null, msPerFrame:number|null, frameCount:number}|null>}
 *   null bila deteksi tidak tersedia (tidak mengganggu ujian).
 */
async function analyze(frames) {
  if (!validFrames(frames)) return null;
  // Pemanasan model bisa lama di perangkat tua. Menunggu sebentar saja; bila belum
  // siap, lewati pengecekan ini (pengecekan berikutnya mencoba lagi), jangan dimatikan.
  const waiting = ensureWindow();
  if (!isReady) {
    await Promise.race([waiting, new Promise((resolve) => setTimeout(resolve, READY_WAIT_MS))]);
  }
  if (!isReady || !win || win.isDestroyed()) return null;

  const id = nextRequestId++;
  const result = await new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      resolve(null);
    }, ANALYZE_TIMEOUT_MS);
    pending.set(id, (value) => {
      clearTimeout(timer);
      resolve(value);
    });
    win.webContents.send("detector-analyze", id, frames);
  });

  if (!result || !Array.isArray(result.results) || result.results.length === 0) return null;

  const perFrame = result.results;
  const msPerFrame = Math.round(perFrame.reduce((sum, r) => sum + r.ms, 0) / perFrame.length);
  return {
    finding: A.decideFinding(perFrame),
    msPerFrame,
    frameCount: A.framesForSpeed(msPerFrame),
  };
}

/** Mulai memanaskan model lebih awal (dipanggil saat ujian diluncurkan). */
function prepare() {
  ensureWindow();
}

function destroy() {
  if (win && !win.isDestroyed()) win.destroy();
  win = null;
  readyPromise = null;
  isReady = false;
}

/**
 * @param {() => import("electron").WebContents|null} getExamContents - jendela ujian
 * @param {string} examUrl - hanya halaman dari alamat ini yang boleh memakai IPC
 */
function registerIpc(getExamContents, examUrl) {
  ipcMain.on("detector-ready", (event, ok) => {
    if (win && !win.isDestroyed() && event.sender === win.webContents && readyResolve) {
      readyResolve(!!ok);
    }
  });

  ipcMain.on("detector-result", (event, id, result) => {
    if (!win || win.isDestroyed() || event.sender !== win.webContents) return;
    const done = pending.get(id);
    if (done) {
      pending.delete(id);
      done(result);
    }
  });

  ipcMain.handle("camera-analyze", async (event, frames) => {
    const exam = getExamContents();
    if (!exam || exam.isDestroyed() || event.sender !== exam) return null;
    if (!exam.getURL().startsWith(examUrl)) return null;
    try {
      return await analyze(frames);
    } catch {
      return null;
    }
  });
}

module.exports = { registerScheme, registerIpc, analyze, prepare, destroy };
