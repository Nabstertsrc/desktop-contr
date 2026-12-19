// Copies the MediaPipe Tasks Vision WASM runtime into public/ and makes sure
// the hand-landmarker model is present, so hand tracking is served from our
// own origin (and bundled inside the Android APK) — no CDN, works offline.
import { createRequire } from 'node:module';
import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, '..', 'public', 'mediapipe');
const wasmOut = join(publicDir, 'wasm');
mkdirSync(wasmOut, { recursive: true });

const require = createRequire(import.meta.url);
// The package root holds the bundle entry; the WASM files live in ./wasm.
const pkgDir = dirname(require.resolve('@mediapipe/tasks-vision'));
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
  const src = join(pkgDir, 'wasm', f);
  const dst = join(wasmOut, f);
  if (!existsSync(dst) || statSync(dst).size !== statSync(src).size) copyFileSync(src, dst);
}

const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const modelPath = join(publicDir, 'hand_landmarker.task');
if (!existsSync(modelPath)) {
  console.log('[mediapipe] downloading hand_landmarker.task …');
  const res = await fetch(MODEL_URL);
  if (!res.ok) throw new Error(`Model download failed: ${res.status}`);
  writeFileSync(modelPath, Buffer.from(await res.arrayBuffer()));
}
console.log('[mediapipe] assets ready in public/mediapipe');
