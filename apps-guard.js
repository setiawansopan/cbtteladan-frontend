"use strict";

/**
 * Daftar aplikasi lain yang harus ditutup sebelum ujian dimulai (browser,
 * dokumen/PDF, chat, dan remote desktop), beserta pemindai dan penutupnya.
 *
 * Modul murni (tanpa Electron) supaya bisa diuji dengan `node --test`.
 * Pemanggilan proses lewat `run(cmd, args)` yang disuntikkan, tanpa shell.
 *
 * Keamanan: nama aplikasi yang dikirim ke osascript berasal dari daftar di
 * bawah ini, bukan dari keluaran daftar proses, sehingga tidak bisa disisipi
 * perintah. Proses milik aplikasi ini sendiri tidak pernah ditutup.
 */

const { execFile } = require("child_process");

// win: nama berkas tanpa .exe, mac: nama aplikasi (.app), linux: nama perintah (maks. 15 huruf).
const BLOCKED_APPS = [
  // Browser
  { id: "chrome", label: "Google Chrome", category: "browser", win: ["chrome"], mac: ["Google Chrome"], linux: ["chrome"] },
  { id: "edge", label: "Microsoft Edge", category: "browser", win: ["msedge"], mac: ["Microsoft Edge"], linux: ["msedge", "microsoft-edge"] },
  { id: "firefox", label: "Mozilla Firefox", category: "browser", win: ["firefox"], mac: ["Firefox"], linux: ["firefox", "firefox-esr"] },
  { id: "opera", label: "Opera", category: "browser", win: ["opera"], mac: ["Opera"], linux: ["opera"] },
  { id: "brave", label: "Brave", category: "browser", win: ["brave"], mac: ["Brave Browser"], linux: ["brave"] },
  { id: "vivaldi", label: "Vivaldi", category: "browser", win: ["vivaldi"], mac: ["Vivaldi"], linux: ["vivaldi-bin"] },
  { id: "chromium", label: "Chromium", category: "browser", win: [], mac: ["Chromium"], linux: ["chromium", "chromium-browse"] },
  { id: "safari", label: "Safari", category: "browser", win: [], mac: ["Safari"], linux: [] },
  { id: "ie", label: "Internet Explorer", category: "browser", win: ["iexplore"], mac: [], linux: [] },
  // Dokumen dan presentasi
  { id: "word", label: "Microsoft Word", category: "dokumen", win: ["winword"], mac: ["Microsoft Word"], linux: [] },
  { id: "excel", label: "Microsoft Excel", category: "dokumen", win: ["excel"], mac: ["Microsoft Excel"], linux: [] },
  { id: "powerpoint", label: "Microsoft PowerPoint", category: "dokumen", win: ["powerpnt"], mac: ["Microsoft PowerPoint"], linux: [] },
  { id: "wps", label: "WPS Office", category: "dokumen", win: ["wps", "et", "wpp"], mac: ["WPS Office"], linux: ["wps", "et", "wpp"] },
  { id: "libreoffice", label: "LibreOffice", category: "dokumen", win: ["soffice", "soffice.bin"], mac: ["LibreOffice"], linux: ["soffice.bin", "soffice"] },
  { id: "iwork", label: "Pages / Numbers / Keynote", category: "dokumen", win: [], mac: ["Pages", "Numbers", "Keynote"], linux: [] },
  // Pembaca PDF
  { id: "acrobat", label: "Adobe Acrobat / Reader", category: "pdf", win: ["acrord32", "acrord64", "acrobat"], mac: ["Adobe Acrobat Reader", "Adobe Acrobat"], linux: [] },
  { id: "sumatra", label: "SumatraPDF", category: "pdf", win: ["sumatrapdf"], mac: [], linux: [] },
  { id: "foxit", label: "Foxit Reader", category: "pdf", win: ["foxitpdfreader", "foxitreader"], mac: [], linux: [] },
  { id: "preview", label: "Preview", category: "pdf", win: [], mac: ["Preview"], linux: [] },
  { id: "evince", label: "Evince", category: "pdf", win: [], mac: [], linux: ["evince"] },
  { id: "okular", label: "Okular", category: "pdf", win: [], mac: [], linux: ["okular"] },
  { id: "atril", label: "Atril", category: "pdf", win: [], mac: [], linux: ["atril"] },
  { id: "zathura", label: "Zathura", category: "pdf", win: [], mac: [], linux: ["zathura"] },
  // Chat
  { id: "whatsapp", label: "WhatsApp", category: "chat", win: ["whatsapp"], mac: ["WhatsApp"], linux: [] },
  { id: "telegram", label: "Telegram", category: "chat", win: ["telegram"], mac: ["Telegram"], linux: ["telegram-deskto"] },
  { id: "discord", label: "Discord", category: "chat", win: ["discord"], mac: ["Discord"], linux: ["discord"] },
  // Remote desktop
  { id: "anydesk", label: "AnyDesk", category: "remote", win: ["anydesk"], mac: ["AnyDesk"], linux: ["anydesk"] },
  { id: "teamviewer", label: "TeamViewer", category: "remote", win: ["teamviewer"], mac: ["TeamViewer"], linux: ["teamviewer"] },
  { id: "rustdesk", label: "RustDesk", category: "remote", win: ["rustdesk"], mac: ["RustDesk"], linux: ["rustdesk"] },
];

const PLATFORM_KEY = { win32: "win", darwin: "mac", linux: "linux" };

/** Keluaran `tasklist /FO CSV /NH` -> [{pid, ppid, name}] (nama huruf kecil tanpa .exe). */
function parseTasklist(output) {
  const procs = [];
  for (const line of String(output).split(/\r?\n/)) {
    const m = line.match(/^"([^"]*)","(\d+)"/);
    if (!m) continue;
    procs.push({ pid: Number(m[2]), ppid: 0, name: m[1].toLowerCase().replace(/\.exe$/, "") });
  }
  return procs;
}

/** Keluaran `ps -o pid=,ppid=,comm=` -> [{pid, ppid, name}]. */
function parsePs(output, platform) {
  const procs = [];
  for (const line of String(output).split(/\r?\n/)) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/);
    if (!m) continue;
    let name = m[3];
    if (platform === "darwin") {
      // Pakai nama .app terluar agar proses helper ikut dihitung sebagai aplikasinya.
      const app = name.match(/([^/]+)\.app\//);
      if (!app) continue;
      name = app[1];
    }
    procs.push({ pid: Number(m[1]), ppid: Number(m[2]), name: name.toLowerCase() });
  }
  return procs;
}

/** pid itu sendiri ditambah seluruh turunannya. */
function descendantsOf(procs, rootPid) {
  const result = new Set([rootPid]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const p of procs) {
      if (!result.has(p.pid) && result.has(p.ppid)) {
        result.add(p.pid);
        grew = true;
      }
    }
  }
  return result;
}

/**
 * Cocokkan proses dengan daftar. `exclude` berisi pid yang tidak boleh dipilih.
 * @returns {Array<{id,label,category,pids:number[],macName:string}>}
 */
function findBlocked(procs, platform, exclude = new Set()) {
  const key = PLATFORM_KEY[platform];
  if (!key) return [];
  const found = [];
  for (const app of BLOCKED_APPS) {
    const names = new Map(app[key].map((n) => [n.toLowerCase(), n]));
    const matched = procs.filter((p) => names.has(p.name) && !exclude.has(p.pid));
    if (matched.length === 0) continue;
    found.push({
      id: app.id,
      label: app.label,
      category: app.category,
      pids: matched.map((p) => p.pid),
      macName: names.get(matched[0].name),
    });
  }
  return found;
}

/** Ringkasan untuk antarmuka (tanpa pid). */
function summarize(found) {
  return found.map((a) => ({ id: a.id, label: a.label, category: a.category, count: a.pids.length }));
}

function defaultRun(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(
      cmd,
      args,
      { encoding: "utf-8", timeout: 10000, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
      (err, stdout) => (err ? reject(err) : resolve(stdout)),
    );
  });
}

function createAppsGuard({ platform = process.platform, run = defaultRun, selfPid = process.pid } = {}) {
  async function listProcesses() {
    if (platform === "win32") return parseTasklist(await run("tasklist", ["/FO", "CSV", "/NH"]));
    const args = platform === "darwin" ? ["-axo", "pid=,ppid=,comm="] : ["-eo", "pid=,ppid=,comm="];
    return parsePs(await run("ps", args), platform);
  }

  /** Aplikasi dari daftar yang sedang berjalan. Kosong bila daftar proses tidak bisa dibaca. */
  async function scan() {
    try {
      const procs = await listProcesses();
      const exclude = platform === "win32" ? new Set([selfPid]) : descendantsOf(procs, selfPid);
      return findBlocked(procs, platform, exclude);
    } catch {
      return [];
    }
  }

  /** Tutup aplikasi hasil scan(). force=false: minta menutup baik-baik; force=true: paksa. */
  async function close(found, { force = false } = {}) {
    const attempt = async (cmd, args) => {
      try {
        await run(cmd, args);
      } catch {
        // Proses mungkin sudah selesai atau tidak boleh ditutup: lanjut ke yang lain
      }
    };

    for (const app of found) {
      if (platform === "win32") {
        for (const pid of app.pids) {
          await attempt("taskkill", force ? ["/PID", String(pid), "/F", "/T"] : ["/PID", String(pid)]);
        }
      } else if (platform === "darwin") {
        if (force) {
          for (const pid of app.pids) await attempt("kill", ["-9", String(pid)]);
        } else {
          await attempt("osascript", ["-e", `tell application "${app.macName}" to quit`]);
        }
      } else {
        for (const pid of app.pids) await attempt("kill", [force ? "-KILL" : "-TERM", String(pid)]);
      }
    }
  }

  return { scan, close };
}

module.exports = {
  BLOCKED_APPS,
  parseTasklist,
  parsePs,
  descendantsOf,
  findBlocked,
  summarize,
  createAppsGuard,
};
