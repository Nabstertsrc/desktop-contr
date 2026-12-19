// Prepares the offline assets the standalone app bundles, so it needs no network at runtime:
//   * MediaPipe hand-tracking WASM + hand_landmarker.task
//   * Vosk speech model for offline voice commands
import { createRequire } from 'node:module';
import { copyFileSync, existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, '..', 'src', 'renderer', 'public');
const mpDir = join(publicDir, 'mediapipe');
const wasmOut = join(mpDir, 'wasm');
const modelsDir = join(publicDir, 'models');
mkdirSync(wasmOut, { recursive: true });
mkdirSync(modelsDir, { recursive: true });

async function download(url, dest, minBytes) {
  console.log(`[assets] downloading ${url}`);
  const tmp = `${dest}.part`;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Download failed (${res.status}): ${url}`);
    writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));
  } catch (err) {
    if (process.platform !== 'win32') throw err;
    // Node's fetch ignores the Windows system proxy; PowerShell honours it.
    console.log('[assets] fetch failed, retrying through PowerShell…');
    execFileSync(
      'powershell.exe',
      ['-NoProfile', '-Command', `$ProgressPreference='SilentlyContinue'; Invoke-WebRequest -UseBasicParsing -Uri '${url}' -OutFile '${tmp}'`],
      { stdio: 'inherit' },
    );
  }
  if (statSync(tmp).size < minBytes) throw new Error(`Download too small: ${url}`);
  renameSync(tmp, dest);
}

// --- MediaPipe ------------------------------------------------------------
const require = createRequire(import.meta.url);
const pkgDir = dirname(require.resolve('@mediapipe/tasks-vision'));
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
  const src = join(pkgDir, 'wasm', f);
  const dst = join(wasmOut, f);
  if (!existsSync(dst) || statSync(dst).size !== statSync(src).size) copyFileSync(src, dst);
}

const handModel = join(mpDir, 'hand_landmarker.task');
if (!existsSync(handModel)) {
  const shared = join(here, '..', '..', 'web', 'public', 'mediapipe', 'hand_landmarker.task');
  if (existsSync(shared)) copyFileSync(shared, handModel);
  else
    await download(
      'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
      handModel,
      1_000_000,
    );
}

// --- Vosk speech model (≈40 MB, small English) ------------------------------
const voskModel = join(modelsDir, 'vosk-model-small-en-us-0.15.tar.gz');
if (!existsSync(voskModel)) {
  await download(
    'https://ccoreilly.github.io/vosk-browser/models/vosk-model-small-en-us-0.15.tar.gz',
    voskModel,
    30_000_000,
  );
}

console.log('[assets] ready');
