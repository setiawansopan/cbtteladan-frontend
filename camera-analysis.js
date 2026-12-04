"use strict";

/**
 * Analisis kamera di perangkat (tidak ada gambar yang disimpan atau dikirim).
 *
 * Modul ini murni (tanpa Electron/DOM) supaya bisa diuji dengan `node --test`.
 * Dipakai di dua tempat: jendela pendeteksi (detector.html) memakai
 * classifyFrame() pada hasil landmark wajah, dan main.js memakai
 * decideFinding() pada beberapa gambar berturut-turut.
 */

/** Jenis temuan; nilainya sama dengan jenis pelanggaran di server. */
const FINDING = {
  SLEEP: "cam_sleep",
  NOT_FOCUSED: "cam_not_focused",
  MULTIPLE: "cam_multiple_faces",
  NO_FACE: "cam_no_face",
};

/** Lebar wajah minimal (rasio terhadap lebar gambar) agar dihitung sebagai peserta. */
const MIN_FACE_RATIO = 0.12;
/** Eye aspect ratio di bawah ini dianggap mata tertutup. */
const EYE_CLOSED_EAR = 0.19;
/** Simpangan hidung dari tengah wajah (0..0.5) di atas ini dianggap menoleh. */
const TURN_THRESHOLD = 0.2;

/** Jeda antar pengecekan: acak 1 sampai 5 menit. */
const MIN_DELAY_MS = 60000;
const MAX_DELAY_MS = 300000;

/** Batas waktu analisis per gambar (ms) untuk perangkat lambat. */
const SLOW_FRAME_MS = 1200;
const TOO_SLOW_FRAME_MS = 3000;

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Rasio buka-tutup mata dari 6 titik landmark (indeks awal `start`). */
function eyeAspectRatio(points, start) {
  const p = (i) => points[start + i];
  const horizontal = dist(p(0), p(3));
  if (horizontal === 0) return 0;
  return (dist(p(1), p(5)) + dist(p(2), p(4))) / (2 * horizontal);
}

function averageEar(points) {
  return (eyeAspectRatio(points, 36) + eyeAspectRatio(points, 42)) / 2;
}

/** Posisi hidung di antara tepi kiri dan kanan wajah: 0.5 = menghadap lurus. */
function noseRatio(points) {
  const left = points[0].x;
  const right = points[16].x;
  const span = right - left;
  if (span === 0) return 0.5;
  return (points[30].x - left) / span;
}

/**
 * @param {{width:number, faces:Array<{box:{width:number}, points:Array<{x:number,y:number}>}>}} input
 * @returns {{faceCount:number, eyesClosed:boolean, turned:boolean}}
 */
function classifyFrame({ width, faces }) {
  const minWidth = width * MIN_FACE_RATIO;
  const counted = (faces || []).filter((f) => f.box.width >= minWidth);
  if (counted.length === 0) {
    return { faceCount: 0, eyesClosed: false, turned: false };
  }
  const main = counted.reduce((a, b) => (b.box.width > a.box.width ? b : a));
  return {
    faceCount: counted.length,
    eyesClosed: averageEar(main.points) < EYE_CLOSED_EAR,
    turned: Math.abs(noseRatio(main.points) - 0.5) > TURN_THRESHOLD,
  };
}

/**
 * Putuskan temuan dari beberapa gambar berturut-turut. Satu gambar tidak
 * pernah cukup (kedipan, kepala menunduk sebentar): minimal 2 gambar sepakat.
 * @returns {string|null} salah satu FINDING atau null
 */
function decideFinding(frames) {
  const n = frames.length;
  if (n < 2) return null;
  const need = n === 2 ? 2 : Math.ceil((n * 2) / 3);
  const count = (pred) => frames.filter(pred).length;

  if (count((f) => f.faceCount >= 2) >= need) return FINDING.MULTIPLE;
  if (count((f) => f.faceCount === 0) >= need) return FINDING.NO_FACE;
  if (count((f) => f.faceCount >= 1 && f.eyesClosed) >= need) return FINDING.SLEEP;
  if (count((f) => f.faceCount >= 1 && f.turned) >= need) return FINDING.NOT_FOCUSED;
  return null;
}

/** Jeda acak sampai pengecekan berikutnya. */
function nextDelayMs(rand = Math.random) {
  return MIN_DELAY_MS + Math.floor(rand() * (MAX_DELAY_MS - MIN_DELAY_MS + 1));
}

/**
 * Jumlah gambar per pengecekan menurut kecepatan perangkat.
 * 3 normal, 2 bila lambat, 0 (nonaktif) bila terlalu lambat sehingga ujian tidak terganggu.
 */
function framesForSpeed(msPerFrame) {
  if (msPerFrame == null) return 3;
  if (msPerFrame >= TOO_SLOW_FRAME_MS) return 0;
  if (msPerFrame >= SLOW_FRAME_MS) return 2;
  return 3;
}

const api = {
  FINDING,
  MIN_FACE_RATIO,
  EYE_CLOSED_EAR,
  TURN_THRESHOLD,
  MIN_DELAY_MS,
  MAX_DELAY_MS,
  eyeAspectRatio,
  averageEar,
  noseRatio,
  classifyFrame,
  decideFinding,
  nextDelayMs,
  framesForSpeed,
};

if (typeof module !== "undefined" && module.exports) {
  module.exports = api;
} else {
  // Dipakai langsung di jendela pendeteksi (<script src>)
  window.CbtCameraAnalysis = api;
}
