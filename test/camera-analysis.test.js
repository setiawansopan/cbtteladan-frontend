"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const A = require("../camera-analysis");

// Wajah sintetis 68 titik: hanya indeks yang dipakai (0, 16, 30, 36-47) yang diisi bermakna.
// eyeOpen: tinggi mata relatif terhadap lebarnya (EAR kasar), noseX: posisi hidung 0..1.
function face({ width = 100, eyeOpen = 0.3, noseX = 0.5 } = {}) {
  const pts = Array.from({ length: 68 }, () => ({ x: 0, y: 0 }));
  pts[0] = { x: 0, y: 50 };
  pts[16] = { x: width, y: 50 };
  pts[30] = { x: width * noseX, y: 60 };
  const eye = (startIdx, x0) => {
    const w = 20;
    const h = w * eyeOpen;
    // urutan landmark mata: sudut luar, atas1, atas2, sudut dalam, bawah2, bawah1
    pts[startIdx] = { x: x0, y: 40 };
    pts[startIdx + 1] = { x: x0 + w * 0.3, y: 40 - h / 2 };
    pts[startIdx + 2] = { x: x0 + w * 0.7, y: 40 - h / 2 };
    pts[startIdx + 3] = { x: x0 + w, y: 40 };
    pts[startIdx + 4] = { x: x0 + w * 0.7, y: 40 + h / 2 };
    pts[startIdx + 5] = { x: x0 + w * 0.3, y: 40 + h / 2 };
  };
  eye(36, 20);
  eye(42, 60);
  return { box: { width }, points: pts };
}

const frame = (faces, width = 320) => A.classifyFrame({ width, faces });

test("eyeAspectRatio: mata terbuka lebih besar dari mata tertutup", () => {
  const open = face({ eyeOpen: 0.3 }).points;
  const closed = face({ eyeOpen: 0.05 }).points;
  assert.ok(A.averageEar(open) > A.EYE_CLOSED_EAR);
  assert.ok(A.averageEar(closed) < A.EYE_CLOSED_EAR);
});

test("classifyFrame: wajah menghadap depan dengan mata terbuka tidak dianggap temuan", () => {
  const r = frame([face({ width: 120 })]);
  assert.deepEqual(r, { faceCount: 1, eyesClosed: false, turned: false });
});

test("classifyFrame: mata tertutup dan kepala menoleh dikenali", () => {
  assert.equal(frame([face({ width: 120, eyeOpen: 0.03 })]).eyesClosed, true);
  assert.equal(frame([face({ width: 120, noseX: 0.85 })]).turned, true);
  assert.equal(frame([face({ width: 120, noseX: 0.15 })]).turned, true);
  assert.equal(frame([face({ width: 120, noseX: 0.58 })]).turned, false);
});

test("classifyFrame: wajah terlalu kecil (orang jauh di belakang) tidak dihitung", () => {
  const r = frame([face({ width: 120 }), face({ width: 20 })]);
  assert.equal(r.faceCount, 1);
  assert.equal(frame([face({ width: 20 })]).faceCount, 0);
  assert.equal(frame([]).faceCount, 0);
});

test("classifyFrame: dua wajah besar dihitung dua", () => {
  assert.equal(frame([face({ width: 120 }), face({ width: 100 })]).faceCount, 2);
});

test("classifyFrame: wajah utama adalah yang terbesar", () => {
  const r = frame([face({ width: 60, eyeOpen: 0.03 }), face({ width: 140, eyeOpen: 0.3 })]);
  assert.equal(r.faceCount, 2);
  assert.equal(r.eyesClosed, false);
});

const ok = { faceCount: 1, eyesClosed: false, turned: false };
const none = { faceCount: 0, eyesClosed: false, turned: false };
const two = { faceCount: 2, eyesClosed: false, turned: false };
const closed = { faceCount: 1, eyesClosed: true, turned: false };
const turned = { faceCount: 1, eyesClosed: false, turned: true };

test("decideFinding: butuh minimal 2 gambar agar tidak salah lapor", () => {
  assert.equal(A.decideFinding([]), null);
  assert.equal(A.decideFinding([none]), null);
});

test("decideFinding: 2 dari 3 gambar sepakat baru dilaporkan", () => {
  assert.equal(A.decideFinding([none, none, ok]), A.FINDING.NO_FACE);
  assert.equal(A.decideFinding([none, ok, ok]), null);
  assert.equal(A.decideFinding([two, two, ok]), A.FINDING.MULTIPLE);
  assert.equal(A.decideFinding([closed, closed, ok]), A.FINDING.SLEEP);
  assert.equal(A.decideFinding([closed, ok, ok]), null, "satu kedipan tidak cukup");
  assert.equal(A.decideFinding([turned, turned, ok]), A.FINDING.NOT_FOCUSED);
});

test("decideFinding: dengan 2 gambar keduanya harus sepakat", () => {
  assert.equal(A.decideFinding([closed, closed]), A.FINDING.SLEEP);
  assert.equal(A.decideFinding([closed, ok]), null);
});

test("decideFinding: prioritas dua wajah > wajah hilang > tertidur > tidak fokus", () => {
  assert.equal(A.decideFinding([two, two, none]), A.FINDING.MULTIPLE);
  assert.equal(A.decideFinding([none, none, closed]), A.FINDING.NO_FACE);
  assert.equal(
    A.decideFinding([{ ...closed, turned: true }, { ...closed, turned: true }, ok]),
    A.FINDING.SLEEP,
  );
});

test("nextDelayMs: acak antara 1 dan 5 menit", () => {
  assert.equal(A.nextDelayMs(() => 0), 60000);
  assert.equal(A.nextDelayMs(() => 0.999999), 60000 + Math.floor(0.999999 * 240001));
  for (let i = 0; i < 200; i++) {
    const ms = A.nextDelayMs();
    assert.ok(ms >= 60000 && ms <= 300000, String(ms));
  }
});

test("framesForSpeed: kurangi jumlah gambar di perangkat lambat dan matikan bila terlalu lambat", () => {
  assert.equal(A.framesForSpeed(null), 3);
  assert.equal(A.framesForSpeed(200), 3);
  assert.equal(A.framesForSpeed(1500), 2);
  assert.equal(A.framesForSpeed(3500), 0);
});

test("taskbar.js memakai jeda yang sama dengan camera-analysis.js", () => {
  const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "taskbar.js"), "utf8");
  assert.equal(Number(src.match(/const CAM_MIN_DELAY_MS = (\d+);/)[1]), A.MIN_DELAY_MS);
  assert.equal(Number(src.match(/const CAM_MAX_DELAY_MS = (\d+);/)[1]), A.MAX_DELAY_MS);
});

test("berkas pendeteksi ikut dikemas di installer", () => {
  const pkg = require("../package.json");
  for (const f of ["apps-guard.js", "camera-analysis.js", "camera-monitor.js", "detector.html", "detector.js", "detector-preload.js", "vendor/face-api.js", "models/*.json", "models/*.bin"]) {
    assert.ok(pkg.build.files.includes(f), f + " belum ada di build.files");
  }
});
