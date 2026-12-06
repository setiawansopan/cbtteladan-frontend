"use strict";
// Pembaruan di dalam aplikasi: unduh pemasang dari rilis GitHub resmi, periksa
// SHA-256 terhadap SHA256SUMS.txt dari rilis yang sama, lalu pasang.
// Modul ini murni (fetch/spawn/openPath disuntikkan) agar mudah diuji.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const REPO = "setiawansopan/cbtteladan-frontend";
const TRUSTED_HOSTS = new Set([
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
]);
const MAX_BYTES = 600 * 1024 * 1024;
const MAX_REDIRECTS = 5;

class UpdateError extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code;
  }
}

function isStrictVersion(v) {
  return typeof v === "string" && /^\d+\.\d+\.\d+$/.test(v);
}

function isNewer(candidate, current) {
  const a = candidate.split(".").map(Number);
  const b = String(current).split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return false;
}

function assetName(version, { platform, arch, appImage } = {}) {
  if (!isStrictVersion(version)) return null;
  if (platform === "win32") return arch === "x64" ? `CBT-Teladan-Setup-${version}.exe` : null;
  if (platform === "darwin") {
    return arch === "arm64" || arch === "x64" ? `CBT-Teladan-${version}-${arch}.dmg` : null;
  }
  if (platform === "linux") return appImage && arch === "x64" ? `CBT-Teladan-${version}-linux.AppImage` : null;
  return null;
}

function assetUrl(version, name) {
  return `https://github.com/${REPO}/releases/download/v${version}/${name}`;
}

function sumsUrl(version) {
  return assetUrl(version, "SHA256SUMS.txt");
}

function isTrustedUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.username && !u.password && TRUSTED_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
}

function parseSums(text) {
  const map = new Map();
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/.exec(line);
    if (m) map.set(m[2], m[1].toLowerCase());
  }
  return map;
}

function windowsInstallArgs() {
  return ["/S", "--updated", "--force-run"];
}

// Mengikuti alihan secara manual supaya setiap lompatan diperiksa.
async function fetchTrusted(fetchFn, url, isTrusted) {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isTrusted(current)) throw new UpdateError("untrusted", "Alamat tidak dipercaya");
    let res;
    try {
      res = await fetchFn(current, { redirect: "manual" });
    } catch (e) {
      throw new UpdateError("download-failed", e && e.message);
    }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) throw new UpdateError("download-failed", "Alihan tanpa tujuan");
      current = new URL(loc, current).href;
      continue;
    }
    return res;
  }
  throw new UpdateError("download-failed", "Terlalu banyak alihan");
}

async function downloadVerified({ fetch: fetchFn, url, dest, expectedSha256, isTrusted = isTrustedUrl, onProgress, maxBytes = MAX_BYTES }) {
  const part = `${dest}.part`;
  const cleanup = () => {
    for (const f of [part, dest]) {
      try { fs.rmSync(f, { force: true }); } catch { /* abaikan */ }
    }
  };
  let fd = null;
  try {
    const res = await fetchTrusted(fetchFn, url, isTrusted);
    if (!res.ok || !res.body) throw new UpdateError("download-failed", `HTTP ${res.status}`);
    const total = Number(res.headers.get("content-length")) || 0;
    if (total > maxBytes) throw new UpdateError("too-large", "Berkas terlalu besar");
    fd = fs.openSync(part, "w", 0o600);
    const hash = crypto.createHash("sha256");
    const reader = res.body.getReader();
    let received = 0;
    for (;;) {
      let chunk;
      try {
        chunk = await reader.read();
      } catch (e) {
        throw new UpdateError("download-failed", e && e.message);
      }
      if (chunk.done) break;
      received += chunk.value.length;
      if (received > maxBytes) throw new UpdateError("too-large", "Berkas terlalu besar");
      hash.update(chunk.value);
      fs.writeSync(fd, chunk.value);
      if (onProgress) onProgress({ received, total, percent: total ? Math.min(100, Math.floor((received / total) * 100)) : 0 });
    }
    fs.closeSync(fd);
    fd = null;
    if (total && received !== total) throw new UpdateError("download-failed", "Unduhan tidak lengkap");
    if (hash.digest("hex") !== String(expectedSha256).toLowerCase()) {
      throw new UpdateError("checksum-mismatch", "Checksum tidak cocok");
    }
    fs.renameSync(part, dest);
    if (onProgress) onProgress({ received, total: total || received, percent: 100 });
  } catch (e) {
    if (fd !== null) { try { fs.closeSync(fd); } catch { /* abaikan */ } }
    cleanup();
    throw e instanceof UpdateError ? e : new UpdateError("download-failed", e && e.message);
  }
}

function createUpdater({ fetch: fetchFn, platform, arch, env = {}, tmpDir, currentVersion, isPackaged, spawn, openPath, isTrusted = isTrustedUrl }) {
  function plan(version) {
    const manual = { mode: "manual", name: null };
    if (!isPackaged || !isStrictVersion(version)) return manual;
    const appImage = platform === "linux" ? env.APPIMAGE : null;
    const name = assetName(version, { platform, arch, appImage });
    if (!name) return manual;
    if (platform === "win32" || platform === "linux") return { mode: "auto", name };
    if (platform === "darwin") return { mode: "dmg", name };
    return manual;
  }

  async function run(version, onProgress = () => {}) {
    try {
      if (!isStrictVersion(version)) throw new UpdateError("bad-version");
      if (!isNewer(version, currentVersion)) throw new UpdateError("not-newer");
      const p = plan(version);
      if (p.mode === "manual") throw new UpdateError("manual", "Pemasangan otomatis tidak tersedia");

      let sumsText;
      try {
        const res = await fetchTrusted(fetchFn, sumsUrl(version), isTrusted);
        if (!res.ok) throw new UpdateError("sums-failed", `HTTP ${res.status}`);
        sumsText = await res.text();
        if (sumsText.length > 65536) throw new UpdateError("sums-failed", "SHA256SUMS terlalu besar");
      } catch (e) {
        throw e instanceof UpdateError && e.code === "sums-failed" ? e : new UpdateError("sums-failed", e && e.message);
      }
      const expected = parseSums(sumsText).get(p.name);
      if (!expected) throw new UpdateError("not-in-sums", "Berkas tidak tercantum di SHA256SUMS");

      const target = platform === "linux" ? env.APPIMAGE : null;
      const dest = target ? `${target}.update` : path.join(tmpDir, p.name);
      onProgress({ phase: "download", percent: 0 });
      await downloadVerified({
        fetch: fetchFn,
        url: assetUrl(version, p.name),
        dest,
        expectedSha256: expected,
        isTrusted,
        onProgress: (x) => onProgress({ phase: "download", percent: x.percent }),
      });

      onProgress({ phase: "install", percent: 100 });
      if (platform === "win32") {
        const child = spawn(dest, windowsInstallArgs(), { detached: true, stdio: "ignore" });
        if (child && child.on) child.on("error", () => {});
        if (child && child.unref) child.unref();
        return { ok: true, action: "installing" };
      }
      if (platform === "linux") {
        fs.chmodSync(dest, 0o755);
        fs.renameSync(dest, target);
        const child = spawn(target, [], { detached: true, stdio: "ignore" });
        if (child && child.on) child.on("error", () => {});
        if (child && child.unref) child.unref();
        return { ok: true, action: "installing" };
      }
      const err = await openPath(dest);
      if (err) throw new UpdateError("open-failed", err);
      return { ok: true, action: "dmg-opened" };
    } catch (e) {
      return { ok: false, code: (e && e.code) || "download-failed", message: e && e.message };
    }
  }

  return { plan, run };
}

module.exports = {
  REPO, UpdateError, isStrictVersion, isNewer, assetName, assetUrl, sumsUrl,
  isTrustedUrl, parseSums, windowsInstallArgs, downloadVerified, createUpdater,
};
