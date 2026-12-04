"use strict";
/* global faceapi, CbtCameraAnalysis, cbtDetector */

// Memproses gambar kamera yang dikirim main.js dan membalas hanya dengan
// angka ringkas (jumlah wajah, mata tertutup, menoleh). Gambar tidak pernah
// disimpan atau dikirim ke mana pun; setelah dianalisis langsung dilepas.

const MODEL_URL = "/models";

function detectOptions() {
  return new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 });
}

async function init() {
  // GPU (WebGL) lebih cepat; bila tidak ada, pakai CPU.
  let ok = false;
  try {
    ok = await faceapi.tf.setBackend("webgl");
  } catch {
    ok = false;
  }
  if (!ok) await faceapi.tf.setBackend("cpu");
  await faceapi.tf.ready();

  await faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL);
  await faceapi.nets.faceLandmark68TinyNet.loadFromUri(MODEL_URL);

  // Pemanasan: gambar pertama selalu lambat (kompilasi shader). Dijalankan di
  // sini supaya pengukuran kecepatan sesudahnya mencerminkan perangkat yang sebenarnya.
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 240;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, 320, 240);
  await faceapi.detectAllFaces(canvas, detectOptions()).withFaceLandmarks(true);
}

async function analyzeFrame(frame) {
  const canvas = document.createElement("canvas");
  canvas.width = frame.width;
  canvas.height = frame.height;
  const ctx = canvas.getContext("2d");
  ctx.putImageData(
    new ImageData(new Uint8ClampedArray(frame.data), frame.width, frame.height),
    0,
    0,
  );

  const started = performance.now();
  const found = await faceapi.detectAllFaces(canvas, detectOptions()).withFaceLandmarks(true);
  const ms = Math.round(performance.now() - started);

  const faces = found.map((f) => ({
    box: { width: f.detection.box.width },
    points: f.landmarks.positions.map((p) => ({ x: p.x, y: p.y })),
  }));
  return { ...CbtCameraAnalysis.classifyFrame({ width: frame.width, faces }), ms };
}

(async () => {
  try {
    await init();
    cbtDetector.ready(true);
  } catch (err) {
    console.error("Pendeteksi kamera gagal dimulai:", err && err.message);
    cbtDetector.ready(false);
    return;
  }

  cbtDetector.onAnalyze(async (id, frames) => {
    try {
      const results = [];
      for (const frame of frames) results.push(await analyzeFrame(frame));
      cbtDetector.sendResult(id, { results });
    } catch (err) {
      cbtDetector.sendResult(id, { error: String((err && err.message) || err) });
    }
  });
})();
