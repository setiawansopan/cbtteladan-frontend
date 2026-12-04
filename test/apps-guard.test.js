"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const G = require("../apps-guard");

const WIN_TASKLIST = [
  '"System Idle Process","0","Services","0","8 K"',
  '"explorer.exe","1200","Console","1","90,000 K"',
  '"chrome.exe","4321","Console","1","200,000 K"',
  '"chrome.exe","4322","Console","1","100,000 K"',
  '"WINWORD.EXE","555","Console","1","80,000 K"',
  '"AcroRd32.exe","777","Console","1","40,000 K"',
  '"CBT Teladan.exe","999","Console","1","150,000 K"',
  '"WhatsApp.exe","888","Console","1","60,000 K"',
].join("\r\n");

const MAC_PS = [
  "    1 0 /sbin/launchd",
  "  310 1 /System/Library/CoreServices/Finder.app/Contents/MacOS/Finder",
  "  400 1 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "  401 400 /Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Framework.framework/Helpers/Google Chrome Helper.app/Contents/MacOS/Google Chrome Helper",
  "  500 1 /Applications/Microsoft Word.app/Contents/MacOS/Microsoft Word",
  "  600 1 /Applications/CBT Teladan.app/Contents/MacOS/CBT Teladan",
  "  610 600 /Applications/CBT Teladan.app/Contents/Frameworks/CBT Teladan Helper.app/Contents/MacOS/CBT Teladan Helper",
  "  700 1 /Applications/Safari.app/Contents/MacOS/Safari",
].join("\n");

const LINUX_PS = [
  "    1     0 systemd",
  " 2000     1 chrome",
  " 2001  2000 chrome",
  " 2100     1 chromium-browse",
  " 2200     1 firefox",
  " 2300     1 soffice.bin",
  " 2400     1 evince",
  " 3000     1 cbt-teladan",
  " 3001  3000 chrome",
  " 3100     1 bash",
].join("\n");

test("parseTasklist membaca nama proses tanpa .exe dalam huruf kecil", () => {
  const procs = G.parseTasklist(WIN_TASKLIST);
  assert.deepEqual(procs.find((p) => p.pid === 555), { pid: 555, ppid: 0, name: "winword" });
  assert.equal(procs.find((p) => p.pid === 999).name, "cbt teladan");
  assert.equal(procs.length, 8);
});

test("parsePs (mac) memakai nama .app terluar sehingga helper ikut aplikasinya", () => {
  const procs = G.parsePs(MAC_PS, "darwin");
  assert.equal(procs.find((p) => p.pid === 401).name, "google chrome");
  assert.equal(procs.find((p) => p.pid === 400).name, "google chrome");
  assert.equal(procs.find((p) => p.pid === 1), undefined, "proses tanpa .app diabaikan");
});

test("parsePs (linux) memakai nama perintah", () => {
  const procs = G.parsePs(LINUX_PS, "linux");
  assert.equal(procs.find((p) => p.pid === 2100).name, "chromium-browse");
  assert.equal(procs.find((p) => p.pid === 3001).ppid, 3000);
});

test("findBlocked (windows) mengelompokkan per aplikasi dan mengabaikan yang lain", () => {
  const found = G.findBlocked(G.parseTasklist(WIN_TASKLIST), "win32", new Set());
  const byId = Object.fromEntries(found.map((a) => [a.id, a]));
  assert.deepEqual(byId.chrome.pids.sort(), [4321, 4322]);
  assert.equal(byId.word.label, "Microsoft Word");
  assert.equal(byId.acrobat.category, "pdf");
  assert.equal(byId.whatsapp.category, "chat");
  assert.equal(found.some((a) => /explorer|cbt/i.test(a.label)), false);
});

test("findBlocked tidak pernah memilih proses aplikasi ini sendiri dan turunannya (mac)", () => {
  const procs = G.parsePs(MAC_PS, "darwin");
  const found = G.findBlocked(procs, "darwin", G.descendantsOf(procs, 600));
  assert.deepEqual(found.map((a) => a.id).sort(), ["chrome", "safari", "word"]);
});

test("findBlocked tidak memilih 'chrome' milik aplikasi ini di Linux (turunan dikecualikan)", () => {
  const procs = G.parsePs(LINUX_PS, "linux");
  const found = G.findBlocked(procs, "linux", G.descendantsOf(procs, 3000));
  const chrome = found.find((a) => a.id === "chrome");
  assert.deepEqual(chrome.pids.sort(), [2000, 2001]);
  assert.equal(found.some((a) => a.pids.includes(3001)), false);
  assert.ok(found.find((a) => a.id === "chromium"));
  assert.ok(found.find((a) => a.id === "libreoffice"));
  assert.ok(found.find((a) => a.id === "evince"));
});

test("descendantsOf mengembalikan pid sendiri dan seluruh turunannya", () => {
  const procs = G.parsePs(LINUX_PS, "linux");
  assert.deepEqual([...G.descendantsOf(procs, 3000)].sort(), [3000, 3001]);
});

function fakeRun(output) {
  const calls = [];
  const run = async (cmd, args) => {
    calls.push([cmd, ...args]);
    if (cmd === "tasklist" || cmd === "ps") return output;
    return "";
  };
  return { run, calls };
}

test("scan lalu close (windows) menutup baik-baik dulu, paksa hanya bila diminta", async () => {
  const { run, calls } = fakeRun(WIN_TASKLIST);
  const guard = G.createAppsGuard({ platform: "win32", run, selfPid: 999 });
  const found = await guard.scan();
  assert.ok(found.length >= 4);

  await guard.close(found, { force: false });
  const graceful = calls.filter((c) => c[0] === "taskkill");
  assert.ok(graceful.length >= 5);
  assert.ok(graceful.every((c) => !c.includes("/F")), "tanpa /F pada penutupan biasa");
  assert.ok(graceful.some((c) => c.join(" ") === "taskkill /PID 4321"));

  calls.length = 0;
  await guard.close(found, { force: true });
  assert.ok(calls.filter((c) => c[0] === "taskkill").every((c) => c.includes("/F") && c.includes("/T")));
});

test("close (mac) memakai osascript dengan nama aplikasi dari daftar sendiri, bukan dari output proses", async () => {
  const { run, calls } = fakeRun(MAC_PS);
  const guard = G.createAppsGuard({ platform: "darwin", run, selfPid: 600 });
  const found = await guard.scan();
  await guard.close(found, { force: false });
  const osa = calls.filter((c) => c[0] === "osascript");
  assert.ok(osa.some((c) => c.join(" ").includes('tell application "Google Chrome" to quit')));
  assert.ok(osa.some((c) => c.join(" ").includes('tell application "Safari" to quit')));
  assert.equal(calls.some((c) => c[0] === "kill"), false);

  calls.length = 0;
  await guard.close(found, { force: true });
  assert.ok(calls.some((c) => c[0] === "kill" && c.includes("-9") && c.includes("400")));
});

test("close (linux) memakai kill -TERM lalu kill -KILL", async () => {
  const { run, calls } = fakeRun(LINUX_PS);
  const guard = G.createAppsGuard({ platform: "linux", run, selfPid: 3000 });
  const found = await guard.scan();
  await guard.close(found, { force: false });
  assert.ok(calls.some((c) => c.join(" ") === "kill -TERM 2000"));
  assert.equal(calls.some((c) => c.includes("3001")), false, "proses milik aplikasi ini tidak disentuh");
  calls.length = 0;
  await guard.close(found, { force: true });
  assert.ok(calls.some((c) => c.join(" ") === "kill -KILL 2100"));
});

test("kegagalan satu perintah tidak menghentikan penutupan yang lain", async () => {
  const calls = [];
  const run = async (cmd, args) => {
    calls.push([cmd, ...args]);
    if (cmd === "tasklist") return WIN_TASKLIST;
    if (args.includes("4321")) throw new Error("access denied");
    return "";
  };
  const guard = G.createAppsGuard({ platform: "win32", run, selfPid: 999 });
  await guard.close(await guard.scan(), { force: false });
  assert.ok(calls.some((c) => c.includes("555")));
});

test("scan mengembalikan daftar kosong bila perintah daftar proses gagal", async () => {
  const guard = G.createAppsGuard({ platform: "linux", run: async () => { throw new Error("ps hilang"); }, selfPid: 1 });
  assert.deepEqual(await guard.scan(), []);
});

test("ringkasan untuk antarmuka tidak membocorkan pid", () => {
  const found = G.findBlocked(G.parseTasklist(WIN_TASKLIST), "win32", new Set());
  const s = G.summarize(found);
  assert.ok(s.every((a) => typeof a.count === "number" && !("pids" in a)));
});

test("semua berkas yang di-require main.js dan modulnya ada di build.files (agar tidak crash di aplikasi hasil build)", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const pkg = require("../package.json");
  const root = path.join(__dirname, "..");
  const seen = new Set();
  const queue = ["main.js", "preload.js", "detector-preload.js"];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const src = fs.readFileSync(path.join(root, file), "utf8");
    for (const m of src.matchAll(/require\("\.\/([\w.-]+)"\)/g)) {
      const dep = m[1].endsWith(".js") ? m[1] : m[1] + ".js";
      if (dep === "app-secret.js") continue; // dibuat saat build
      assert.ok(pkg.build.files.includes(dep), `${dep} (di-require oleh ${file}) belum ada di build.files`);
      queue.push(dep);
    }
  }
});
