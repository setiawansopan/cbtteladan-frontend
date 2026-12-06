"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const U = require("../self-update");

const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

test("hanya versi tiga angka yang diterima", () => {
  assert.equal(U.isStrictVersion("5.2.0"), true);
  for (const bad of ["5.2", "5.2.0.1", "v5.2.0", "5.2.0-rc1", "", "../5.2.0", "5.2.0/../x", null, undefined, 5]) {
    assert.equal(U.isStrictVersion(bad), false, String(bad));
  }
});

test("nama berkas pemasang sesuai platform dan arsitektur", () => {
  assert.equal(U.assetName("5.2.0", { platform: "win32", arch: "x64" }), "CBT-Teladan-Setup-5.2.0.exe");
  assert.equal(U.assetName("5.2.0", { platform: "darwin", arch: "arm64" }), "CBT-Teladan-5.2.0-arm64.dmg");
  assert.equal(U.assetName("5.2.0", { platform: "darwin", arch: "x64" }), "CBT-Teladan-5.2.0-x64.dmg");
  assert.equal(U.assetName("5.2.0", { platform: "linux", arch: "x64", appImage: "/home/a/CBT.AppImage" }), "CBT-Teladan-5.2.0-linux.AppImage");
  // Linux tanpa AppImage (mis. .deb) tidak bisa dipasang otomatis; arsitektur lain tidak punya berkasnya
  assert.equal(U.assetName("5.2.0", { platform: "linux", arch: "x64" }), null);
  assert.equal(U.assetName("5.2.0", { platform: "win32", arch: "arm64" }), null);
  assert.equal(U.assetName("bukan-versi", { platform: "win32", arch: "x64" }), null);
});

test("alamat unduhan selalu di rilis repo yang tetap", () => {
  assert.equal(
    U.assetUrl("5.2.0", "CBT-Teladan-Setup-5.2.0.exe"),
    "https://github.com/setiawansopan/cbtteladan-frontend/releases/download/v5.2.0/CBT-Teladan-Setup-5.2.0.exe",
  );
  assert.equal(U.sumsUrl("5.2.0"), "https://github.com/setiawansopan/cbtteladan-frontend/releases/download/v5.2.0/SHA256SUMS.txt");
});

test("hanya host GitHub lewat https yang dipercaya", () => {
  assert.equal(U.isTrustedUrl("https://github.com/x/y"), true);
  assert.equal(U.isTrustedUrl("https://release-assets.githubusercontent.com/a?b=c"), true);
  assert.equal(U.isTrustedUrl("https://objects.githubusercontent.com/a"), true);
  for (const bad of ["http://github.com/x", "https://github.com.evil.example/x", "https://evilgithub.com/x", "https://example.com/x", "ftp://github.com/x", "file:///etc/passwd", "bukan url", "https://user@evil.example/x"]) {
    assert.equal(U.isTrustedUrl(bad), false, bad);
  }
});

test("membaca SHA256SUMS dalam format sha256sum", () => {
  const a = "a".repeat(64);
  const b = "B".repeat(64);
  const sums = U.parseSums(`${a}  CBT-Teladan-Setup-5.2.0.exe\n${b} *CBT-Teladan-5.2.0-x64.dmg\nsampah\n\n`);
  assert.equal(sums.get("CBT-Teladan-Setup-5.2.0.exe"), a);
  assert.equal(sums.get("CBT-Teladan-5.2.0-x64.dmg"), "b".repeat(64));
  assert.equal(sums.size, 2);
});

test("argumen pemasang senyap Windows", () => {
  assert.deepEqual(U.windowsInstallArgs(), ["/S", "--updated", "--force-run"]);
});

// --- Unduhan dengan verifikasi, memakai server HTTP lokal ---
function startServer(routes) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const route = routes[req.url];
      if (!route) { res.writeHead(404); return res.end(); }
      if (route.redirect) { res.writeHead(302, { location: route.redirect }); return res.end(); }
      res.writeHead(200, { "content-length": route.body.length, ...(route.headers || {}) });
      if (route.cut) { res.write(route.body.subarray(0, route.cut)); return res.destroy(); }
      res.end(route.body);
    });
    server.listen(0, "127.0.0.1", () => resolve({ server, base: `http://127.0.0.1:${server.address().port}` }));
  });
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "cbt-su-test-"));
const trustLocal = (url) => url.startsWith("http://127.0.0.1");

test("unduhan lolos bila checksum cocok dan melaporkan kemajuan", async () => {
  const body = crypto.randomBytes(300000);
  const { server, base } = await startServer({ "/f": { body } });
  const dest = path.join(tmp(), "f.bin");
  const seen = [];
  try {
    await U.downloadVerified({ fetch, url: `${base}/f`, dest, expectedSha256: sha(body), isTrusted: trustLocal, onProgress: (p) => seen.push(p) });
    assert.ok(fs.readFileSync(dest).equals(body));
    assert.ok(seen.length > 0 && seen.at(-1).percent === 100);
  } finally { server.close(); }
});

test("checksum tidak cocok: berkas dihapus dan unduhan gagal", async () => {
  const body = crypto.randomBytes(1000);
  const { server, base } = await startServer({ "/f": { body } });
  const dest = path.join(tmp(), "f.bin");
  try {
    await assert.rejects(
      U.downloadVerified({ fetch, url: `${base}/f`, dest, expectedSha256: "0".repeat(64), isTrusted: trustLocal }),
      (e) => e.code === "checksum-mismatch",
    );
    assert.equal(fs.existsSync(dest), false);
  } finally { server.close(); }
});

test("unduhan terpotong dianggap gagal", async () => {
  const body = crypto.randomBytes(5000);
  const { server, base } = await startServer({ "/f": { body, cut: 1000 } });
  const dest = path.join(tmp(), "f.bin");
  try {
    await assert.rejects(U.downloadVerified({ fetch, url: `${base}/f`, dest, expectedSha256: sha(body), isTrusted: trustLocal }), (e) => ["download-failed", "checksum-mismatch"].includes(e.code));
    assert.equal(fs.existsSync(dest), false);
  } finally { server.close(); }
});

test("berkas terlalu besar ditolak sebelum diunduh penuh", async () => {
  const body = crypto.randomBytes(5000);
  const { server, base } = await startServer({ "/f": { body } });
  const dest = path.join(tmp(), "f.bin");
  try {
    await assert.rejects(U.downloadVerified({ fetch, url: `${base}/f`, dest, expectedSha256: sha(body), isTrusted: trustLocal, maxBytes: 1000 }), (e) => e.code === "too-large");
    assert.equal(fs.existsSync(dest), false);
  } finally { server.close(); }
});

test("alihan ke host yang tidak dipercaya ditolak", async () => {
  const { server, base } = await startServer({ "/f": { redirect: "http://localhost:1/evil" } });
  const dest = path.join(tmp(), "f.bin");
  try {
    await assert.rejects(
      U.downloadVerified({ fetch, url: `${base}/f`, dest, expectedSha256: "0".repeat(64), isTrusted: trustLocal }),
      (e) => ["untrusted", "download-failed"].includes(e.code),
    );
    assert.equal(fs.existsSync(dest), false);
  } finally { server.close(); }
});

test("alamat awal yang tidak dipercaya langsung ditolak tanpa permintaan", async () => {
  let called = false;
  await assert.rejects(
    U.downloadVerified({ fetch: async () => { called = true; }, url: "https://evil.example/x", dest: path.join(tmp(), "x"), expectedSha256: "0".repeat(64), isTrusted: U.isTrustedUrl }),
    (e) => e.code === "untrusted",
  );
  assert.equal(called, false);
});

// --- Alur lengkap dengan pemanggil palsu ---
async function makeUpdater({ platform, arch = "x64", env = {}, files, extra = {} }) {
  const calls = { spawn: [], opened: [] };
  const dir = tmp();
  const fakeFetch = async (url) => {
    const entry = files[url];
    if (!entry) return new Response("tidak ada", { status: 404 });
    return new Response(entry, { status: 200, headers: { "content-length": String(entry.length) } });
  };
  const updater = U.createUpdater({
    fetch: fakeFetch,
    platform,
    arch,
    env,
    tmpDir: dir,
    currentVersion: "5.1.0",
    isPackaged: true,
    spawn: (cmd, args, opts) => {
      calls.spawn.push([cmd, args, opts]);
      return { once() {}, unref() {}, on() {} };
    },
    openPath: async (p) => { calls.opened.push(p); return ""; },
    ...extra,
  });
  return { updater, calls, dir };
}

function release(version, name, body) {
  return {
    [U.assetUrl(version, name)]: body,
    [U.sumsUrl(version)]: Buffer.from(`${sha(body)}  ${name}\n`),
  };
}

test("Windows: unduh, verifikasi, lalu jalankan pemasang senyap", async () => {
  const body = crypto.randomBytes(2000);
  const name = "CBT-Teladan-Setup-5.2.0.exe";
  const { updater, calls, dir } = await makeUpdater({ platform: "win32", files: release("5.2.0", name, body) });
  const phases = [];
  const result = await updater.run("5.2.0", (p) => phases.push(p.phase));
  assert.equal(result.ok, true);
  assert.equal(result.action, "installing");
  assert.ok(phases.includes("download") && phases.includes("install"));
  assert.equal(calls.spawn.length, 1);
  const [cmd, args, opts] = calls.spawn[0];
  assert.ok(cmd.endsWith(name) && cmd.startsWith(dir));
  assert.deepEqual(args, ["/S", "--updated", "--force-run"]);
  assert.equal(opts.detached, true);
  assert.ok(fs.readFileSync(cmd).equals(body));
});

test("macOS: membuka DMG, tanpa menjalankan perintah lain", async () => {
  const body = crypto.randomBytes(2000);
  const name = "CBT-Teladan-5.2.0-arm64.dmg";
  const { updater, calls } = await makeUpdater({ platform: "darwin", arch: "arm64", files: release("5.2.0", name, body) });
  const result = await updater.run("5.2.0", () => {});
  assert.equal(result.ok, true);
  assert.equal(result.action, "dmg-opened");
  assert.equal(calls.spawn.length, 0);
  assert.equal(calls.opened.length, 1);
  assert.ok(calls.opened[0].endsWith(name));
});

test("Linux AppImage: mengganti berkas lama dan menjalankan yang baru", async () => {
  const body = Buffer.from("#!/bin/sh\necho baru\n");
  const name = "CBT-Teladan-5.2.0-linux.AppImage";
  const home = tmp();
  const target = path.join(home, "CBT-Teladan.AppImage");
  fs.writeFileSync(target, "lama");
  const { updater, calls } = await makeUpdater({ platform: "linux", env: { APPIMAGE: target }, files: release("5.2.0", name, body) });
  const result = await updater.run("5.2.0", () => {});
  assert.equal(result.ok, true);
  assert.equal(fs.readFileSync(target, "utf8"), body.toString());
  assert.ok((fs.statSync(target).mode & 0o111) !== 0, "harus bisa dijalankan");
  assert.equal(calls.spawn[0][0], target);
  assert.equal(fs.readdirSync(home).length, 1, "berkas sementara tidak tersisa");
});

test("checksum di SHA256SUMS tidak cocok: tidak dipasang", async () => {
  const body = crypto.randomBytes(2000);
  const name = "CBT-Teladan-Setup-5.2.0.exe";
  const files = { [U.assetUrl("5.2.0", name)]: body, [U.sumsUrl("5.2.0")]: Buffer.from(`${"0".repeat(64)}  ${name}\n`) };
  const { updater, calls } = await makeUpdater({ platform: "win32", files });
  const result = await updater.run("5.2.0", () => {});
  assert.equal(result.ok, false);
  assert.equal(result.code, "checksum-mismatch");
  assert.equal(calls.spawn.length, 0);
});

test("tanpa SHA256SUMS atau berkas tidak tercantum: tidak dipasang", async () => {
  const body = crypto.randomBytes(500);
  const name = "CBT-Teladan-Setup-5.2.0.exe";
  let r = await (await makeUpdater({ platform: "win32", files: { [U.assetUrl("5.2.0", name)]: body } })).updater.run("5.2.0", () => {});
  assert.equal(r.code, "sums-failed");
  r = await (await makeUpdater({ platform: "win32", files: { [U.assetUrl("5.2.0", name)]: body, [U.sumsUrl("5.2.0")]: Buffer.from(`${sha(body)}  lain.exe\n`) } })).updater.run("5.2.0", () => {});
  assert.equal(r.code, "not-in-sums");
});

test("versi tidak valid atau tidak lebih baru ditolak", async () => {
  const { updater } = await makeUpdater({ platform: "win32", files: {} });
  assert.equal((await updater.run("5.2", () => {})).code, "bad-version");
  assert.equal((await updater.run("5.1.0", () => {})).code, "not-newer");
  assert.equal((await updater.run("5.0.9", () => {})).code, "not-newer");
});

test("plan: otomatis, hanya buka DMG, atau manual", async () => {
  const win = (await makeUpdater({ platform: "win32", files: {} })).updater.plan("5.2.0");
  assert.equal(win.mode, "auto");
  const mac = (await makeUpdater({ platform: "darwin", arch: "arm64", files: {} })).updater.plan("5.2.0");
  assert.equal(mac.mode, "dmg");
  const deb = (await makeUpdater({ platform: "linux", files: {} })).updater.plan("5.2.0");
  assert.equal(deb.mode, "manual");
  const dev = U.createUpdater({ fetch, platform: "win32", arch: "x64", env: {}, tmpDir: tmp(), currentVersion: "5.1.0", isPackaged: false });
  assert.equal(dev.plan("5.2.0").mode, "manual", "mode pengembangan tidak memasang apa pun");
  assert.equal(win.name, "CBT-Teladan-Setup-5.2.0.exe");
});
