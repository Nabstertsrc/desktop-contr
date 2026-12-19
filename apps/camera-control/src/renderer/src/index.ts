import type { HandLandmarkerResult } from '@mediapipe/tasks-vision';
import { ACTIONS, runAction, type ActionId } from '@gestures/actions';
import type { HandFrame } from '@gestures/classify';
import {
  buildGesture,
  gestureSeparation,
  GestureRecorder,
  loadCustomGestures,
  saveCustomGestures,
  type CustomGesture,
} from '@gestures/custom';
import { GestureEngine, type EngineMode } from '@gestures/engine';
import {
  DEFAULT_SETTINGS,
  GESTURE_INFO,
  loadSettings,
  saveSettings,
  type GestureId,
  type GestureSettings,
} from '@gestures/settings';
import { HAND_CONNECTIONS, HandTracker } from '@gestures/tracker';
import {
  APP_TARGETS,
  DEFAULT_VOICE,
  loadVoiceSettings,
  normalisePhrase,
  saveVoiceSettings,
  targetLabel,
  VoiceController,
  type VoiceCommand,
  type VoiceSettings,
  type VoiceTarget,
} from './voice';

const MODE_LABEL: Record<EngineMode, string> = {
  idle: 'Show your hand',
  move: '☝️ Moving',
  precision: '☝️ Precision',
  pinch: '🤏 Click',
  drag: '🤏 Dragging',
  rightClick: '🫰 Right-click',
  scroll: '✌️ Scrolling',
  swipe: '3️⃣ Swipe',
  paused: '✊ Paused',
  hold: '👍 Hold…',
  twoHands: '🙌 Two hands',
  custom: '✨ Learned gesture',
};

const MODE_HINT: Record<GestureSettings['pointerMode'], string> = {
  touchpad:
    'Your index fingertip works like a finger on a touchscreen: the green box on the preview is the touch area. Pinch to tap.',
  relative: 'Move your hand to nudge the cursor, like a laptop trackpad. Fist = lift your finger and reposition.',
  absolute: 'The whole camera view maps to the screen — point at where you want the cursor.',
};

const GESTURE_ORDER: GestureId[] = ['spread', 'together', 'swipeLeft', 'swipeRight', 'thumbsUp', 'fistHold'];
const CAMERA_KEY = 'desktop-contr.pc-camera-id';
const VOICE_ON_KEY = 'desktop-contr.voice-on';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const appEl = $('app');
const dotEl = $('dot');
const stageEl = $('stage');
const videoEl = $<HTMLVideoElement>('video');
const canvasEl = $<HTMLCanvasElement>('canvas');
const emptyMsgEl = $('emptyMsg');
const modeLabelEl = $('modeLabel');
const fpsLabelEl = $('fpsLabel');
const toastEl = $('toast');
const errorBoxEl = $('errorBox');
const learnOverlayEl = $('learnOverlay');
const learnTextEl = $('learnText');
const learnBarEl = $('learnBar');

const toggleBtn = $<HTMLButtonElement>('toggleBtn');
const pauseBtn = $<HTMLButtonElement>('pauseBtn');
const pinBtn = $<HTMLButtonElement>('pinBtn');
const miniBtn = $<HTMLButtonElement>('miniBtn');
const cameraSelect = $<HTMLSelectElement>('cameraSelect');
const modeTouchBtn = $<HTMLButtonElement>('modeTouch');
const modeRelBtn = $<HTMLButtonElement>('modeRel');
const modeAbsBtn = $<HTMLButtonElement>('modeAbs');
const modeHintEl = $('modeHint');
const padRow = $('padRow');
const padRange = $<HTMLInputElement>('padRange');
const padVal = $('padVal');
const speedRange = $<HTMLInputElement>('speedRange');
const speedVal = $('speedVal');
const smoothRange = $<HTMLInputElement>('smoothRange');
const smoothVal = $('smoothVal');
const mirrorCheck = $<HTMLInputElement>('mirrorCheck');
const resetBtn = $<HTMLButtonElement>('resetBtn');

const gestureNameEl = $<HTMLInputElement>('gestureName');
const learnBtn = $<HTMLButtonElement>('learnBtn');
const learnCancel = $<HTMLButtonElement>('learnCancel');
const customListEl = $('customList');

const voiceBtn = $<HTMLButtonElement>('voiceBtn');
const voiceStatusEl = $('voiceStatus');
const heardEl = $('heard');
const wakeCheck = $<HTMLInputElement>('wakeCheck');
const voiceListEl = $('voiceList');
const newPhraseEl = $<HTMLInputElement>('newPhrase');
const newTargetEl = $<HTMLSelectElement>('newTarget');
const addVoiceBtn = $<HTMLButtonElement>('addVoice');

let settings: GestureSettings = loadSettings();
let customGestures: CustomGesture[] = loadCustomGestures();
let voiceSettings: VoiceSettings = loadVoiceSettings();
let running = false;
let paused = false;
let pinned = false;
let mini = false;
let toastTimer: number | null = null;
let fpsTimer = 0;

const inject = (evt: Parameters<typeof window.camControl.inject>[0]) => window.camControl.inject(evt);

// --- Small UI helpers ------------------------------------------------------

function showToast(text: string): void {
  toastEl.textContent = text;
  toastEl.classList.remove('hidden');
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.add('hidden'), 1500);
}

function showError(msg: string | null): void {
  errorBoxEl.classList.toggle('hidden', !msg);
  errorBoxEl.textContent = msg ?? '';
}

function fillActionOptions(sel: HTMLSelectElement, current: string, includeApp: boolean): void {
  sel.innerHTML = '';
  for (const a of Object.keys(ACTIONS) as ActionId[]) {
    if (includeApp && a === 'none') continue;
    const opt = document.createElement('option');
    opt.value = a;
    opt.textContent = ACTIONS[a].label;
    sel.appendChild(opt);
  }
  if (includeApp) {
    for (const a of APP_TARGETS) {
      const opt = document.createElement('option');
      opt.value = a.id;
      opt.textContent = `App: ${a.label}`;
      sel.appendChild(opt);
    }
  }
  sel.value = current;
}

// --- Engine + tracker ------------------------------------------------------

const engine = new GestureEngine(settings, {
  send: (evt) => {
    if (!paused) inject(evt);
  },
  onAction: (text) => showToast(text),
});
engine.setCustomGestures(customGestures);

function toFrames(r: HandLandmarkerResult): HandFrame[] {
  const out: HandFrame[] = [];
  for (let i = 0; i < r.landmarks.length; i++) {
    const world = r.worldLandmarks[i];
    if (!world || world.length < 21) continue;
    out.push({ image: r.landmarks[i], world });
  }
  return out;
}

function drawOverlay(r: HandLandmarkerResult, active: boolean): void {
  const w = videoEl.videoWidth;
  const h = videoEl.videoHeight;
  if (!w || !h) return;
  if (canvasEl.width !== w || canvasEl.height !== h) {
    canvasEl.width = w;
    canvasEl.height = h;
  }
  const ctx = canvasEl.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, w, h);
  const lw = Math.max(2, w / 160);

  // The touch area: your index fingertip inside this box maps onto the whole screen.
  if (settings.pointerMode === 'touchpad') {
    const m = settings.padMargin;
    ctx.save();
    ctx.setLineDash([lw * 4, lw * 3]);
    ctx.lineWidth = lw;
    ctx.strokeStyle = 'rgba(34,197,94,0.75)';
    ctx.strokeRect(m * w, m * h, (1 - 2 * m) * w, (1 - 2 * m) * h);
    ctx.restore();
  }

  for (const lm of r.landmarks) {
    ctx.strokeStyle = active ? 'rgba(14,143,227,0.95)' : 'rgba(148,163,180,0.85)';
    ctx.lineWidth = lw;
    ctx.beginPath();
    for (const c of HAND_CONNECTIONS) {
      ctx.moveTo(lm[c.start].x * w, lm[c.start].y * h);
      ctx.lineTo(lm[c.end].x * w, lm[c.end].y * h);
    }
    ctx.stroke();
    ctx.fillStyle = '#fff';
    for (const p of lm) {
      ctx.beginPath();
      ctx.arc(p.x * w, p.y * h, lw * 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#22c55e';
    for (const i of [4, 8]) {
      ctx.beginPath();
      ctx.arc(lm[i].x * w, lm[i].y * h, lw * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// --- Learning gestures -----------------------------------------------------

const recorder = new GestureRecorder({
  onPhase: (phase, info, progress) => {
    const on = phase !== 'idle';
    learnOverlayEl.classList.toggle('hidden', !on);
    learnTextEl.textContent = info;
    learnBarEl.style.width = `${Math.round(progress * 100)}%`;
    learnBtn.classList.toggle('hidden', on);
    learnCancel.classList.toggle('hidden', !on);
  },
  onFail: (reason) => showError(reason),
  onDone: (samples) => {
    const name = gestureNameEl.value.trim() || `Gesture ${customGestures.length + 1}`;
    const g = buildGesture(name, samples);
    // Warn if it is easy to confuse with one you already taught.
    let warning: string | null = null;
    for (const other of customGestures) {
      const sep = gestureSeparation(g, other);
      if (sep < Math.max(g.threshold, other.threshold) * 1.15) {
        warning = `“${name}” looks very similar to “${other.name}” — they may get mixed up. Try a more different pose.`;
        break;
      }
    }
    customGestures = [...customGestures, g];
    persistCustom();
    gestureNameEl.value = '';
    updateLearnEnabled();
    showError(warning);
    showToast(`✨ Learned “${name}” — now pick what it does`);
  },
});

function persistCustom(): void {
  saveCustomGestures(customGestures);
  engine.setCustomGestures(customGestures);
  renderCustomList();
}

function updateLearnEnabled(): void {
  learnBtn.disabled = !running;
  learnBtn.title = running ? '' : 'Start the camera first';
}

function renderCustomList(): void {
  customListEl.innerHTML = '';
  if (customGestures.length === 0) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = 'No learned gestures yet.';
    customListEl.appendChild(p);
    return;
  }
  for (const g of customGestures) {
    const row = document.createElement('div');
    row.className = 'custom-row';

    const head = document.createElement('div');
    head.className = 'custom-head';
    const enabled = document.createElement('input');
    enabled.type = 'checkbox';
    enabled.checked = g.enabled;
    enabled.title = 'Enabled';
    enabled.addEventListener('change', () => {
      g.enabled = enabled.checked;
      persistCustom();
    });
    const name = document.createElement('span');
    name.className = 'grow';
    name.textContent = `✨ ${g.name}`;
    const del = document.createElement('button');
    del.className = 'icon-x';
    del.textContent = '✕';
    del.title = 'Delete';
    del.addEventListener('click', () => {
      customGestures = customGestures.filter((x) => x.id !== g.id);
      persistCustom();
    });
    head.append(enabled, name, del);

    const pair = document.createElement('div');
    pair.className = 'pair';
    const action = document.createElement('select');
    fillActionOptions(action, g.action, false);
    action.addEventListener('change', () => {
      g.action = action.value as ActionId;
      persistCustom();
    });
    const hold = document.createElement('select');
    for (const ms of [200, 400, 800, 1200]) {
      const o = document.createElement('option');
      o.value = String(ms);
      o.textContent = `hold ${(ms / 1000).toFixed(1)} s`;
      hold.appendChild(o);
    }
    hold.value = String(g.holdMs);
    hold.addEventListener('change', () => {
      g.holdMs = Number(hold.value);
      persistCustom();
    });
    pair.append(action, hold);

    row.append(head, pair);
    customListEl.appendChild(row);
  }
}

learnBtn.addEventListener('click', () => {
  if (!running) return showError('Start the camera first, then teach a gesture.');
  showError(null);
  if (paused) setPaused(false);
  recorder.start();
});
learnCancel.addEventListener('click', () => recorder.cancel());
gestureNameEl.addEventListener('keydown', (e) => e.key === 'Enter' && learnBtn.click());

// --- Camera loop -------------------------------------------------------------

const tracker = new HandTracker(
  videoEl,
  (result, aspect, t) => {
    const frames = toFrames(result);

    if (recorder.active) {
      engine.reset();
      recorder.feed(frames, t);
      modeLabelEl.textContent = '🎓 Learning…';
      drawOverlay(result, true);
      return;
    }

    if (paused) {
      drawOverlay(result, false);
      modeLabelEl.textContent = '⏸ Paused (Ctrl+Shift+H)';
      return;
    }
    const st = engine.process(frames, aspect, t);
    modeLabelEl.textContent = st.mode === 'custom' && st.custom ? `✨ ${st.custom}` : MODE_LABEL[st.mode];
    if (!document.hidden) drawOverlay(result, st.mode !== 'paused' && st.mode !== 'idle');
    if (t - fpsTimer > 500) {
      fpsTimer = t;
      fpsLabelEl.textContent = `${Math.round(tracker.fps)} fps`;
    }
  },
  () => {
    stopCamera();
    showError('Camera disconnected.');
  },
);

async function populateCameras(): Promise<void> {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const cams = devices.filter((d) => d.kind === 'videoinput');
    const saved = localStorage.getItem(CAMERA_KEY) || '';
    cameraSelect.innerHTML = '';
    const defOpt = document.createElement('option');
    defOpt.value = '';
    defOpt.textContent = cams.length ? 'Default webcam' : 'No camera detected';
    cameraSelect.appendChild(defOpt);
    cams.forEach((c, idx) => {
      const opt = document.createElement('option');
      opt.value = c.deviceId;
      opt.textContent = c.label || `Camera ${idx + 1}`;
      cameraSelect.appendChild(opt);
    });
    if (saved && cams.some((c) => c.deviceId === saved)) cameraSelect.value = saved;
  } catch {
    /* ignore */
  }
}

async function startCamera(): Promise<void> {
  showError(null);
  toggleBtn.disabled = true;
  toggleBtn.textContent = 'Starting…';
  modeLabelEl.textContent = 'Loading model…';
  try {
    const deviceId = cameraSelect.value || undefined;
    await tracker.start('user', deviceId);
    running = true;
    paused = false;
    emptyMsgEl.classList.add('hidden');
    toggleBtn.disabled = false;
    toggleBtn.textContent = 'Stop Camera';
    toggleBtn.className = 'btn danger';
    pauseBtn.disabled = false;
    pauseBtn.textContent = 'Pause';
    dotEl.className = 'dot live';
    window.camControl.keepAwake(true);
    updateLearnEnabled();
    await populateCameras();
  } catch (e) {
    running = false;
    toggleBtn.disabled = false;
    toggleBtn.textContent = 'Start Camera';
    toggleBtn.className = 'btn primary';
    modeLabelEl.textContent = 'Stopped';
    showError(`Could not start camera: ${(e as Error).message}`);
  }
}

function stopCamera(): void {
  recorder.cancel();
  tracker.stop();
  engine.reset();
  running = false;
  paused = false;
  if (!voice.isRunning) window.camControl.keepAwake(false);
  canvasEl.getContext('2d')?.clearRect(0, 0, canvasEl.width, canvasEl.height);
  emptyMsgEl.classList.remove('hidden');
  toggleBtn.textContent = 'Start Camera';
  toggleBtn.className = 'btn primary';
  pauseBtn.disabled = true;
  pauseBtn.textContent = 'Pause';
  modeLabelEl.textContent = 'Stopped';
  fpsLabelEl.textContent = '-- fps';
  dotEl.className = 'dot';
  updateLearnEnabled();
}

function setPaused(next: boolean): void {
  if (!running || paused === next) return;
  paused = next;
  if (paused) {
    engine.reset();
    pauseBtn.textContent = 'Resume';
    dotEl.className = 'dot paused';
    showToast('⏸ Hand control paused');
  } else {
    pauseBtn.textContent = 'Pause';
    dotEl.className = 'dot live';
    showToast('▶ Hand control resumed');
  }
}

// --- Voice commands --------------------------------------------------------------

const voice = new VoiceController(new URL('models/vosk-model-small-en-us-0.15.tar.gz', document.baseURI).href, {
  onState: (state, info) => {
    voiceBtn.textContent = state === 'off' || state === 'error' ? 'Turn on voice' : 'Turn off voice';
    voiceBtn.disabled = state === 'loading';
    voiceBtn.className = state === 'listening' || state === 'dictating' ? 'btn danger' : 'btn ghost';
    voiceStatusEl.textContent =
      info ?? (state === 'off' ? 'Off. Runs offline on your PC — nothing is sent anywhere.' : '');
    heardEl.classList.toggle('hidden', state === 'off' || state === 'error' || state === 'loading');
    if (state === 'off' || state === 'error') localStorage.removeItem(VOICE_ON_KEY);
    else if (state === 'listening') localStorage.setItem(VOICE_ON_KEY, '1');
    if (state === 'listening' || state === 'dictating') window.camControl.keepAwake(true);
    else if (!running) window.camControl.keepAwake(false);
  },
  onHeard: (text, kind) => {
    heardEl.className = `heard${kind === 'command' ? ' cmd' : kind === 'ignored' ? ' ignored' : ''}`;
    heardEl.textContent =
      kind === 'command' ? `✔ ${text}` : kind === 'ignored' ? `ignored: ${text}` : kind === 'dictation' ? `⌨ ${text}` : `… ${text}`;
  },
  onCommand: (cmd) => runVoiceTarget(cmd.target, cmd.phrase),
  onDictation: (text) => inject({ kind: 'text', value: text }),
});

function runVoiceTarget(target: VoiceTarget, phrase: string): void {
  switch (target) {
    case 'app:pause':
      setPaused(true);
      break;
    case 'app:resume':
      setPaused(false);
      break;
    case 'app:dictateStart':
      voice.startDictation();
      break;
    case 'app:dictateStop':
      voice.stopDictation();
      break;
    default:
      // Voice works even while hand control is paused.
      runAction(target as ActionId, inject);
      showToast(`🎤 ${phrase}`);
  }
}

function persistVoice(): void {
  saveVoiceSettings(voiceSettings);
  voice.updateSettings(voiceSettings);
  renderVoiceList();
}

function renderVoiceList(): void {
  voiceListEl.innerHTML = '';
  for (const cmd of voiceSettings.commands) {
    const row = document.createElement('div');
    row.className = 'voice-row';
    const head = document.createElement('div');
    head.className = 'voice-head';
    const phrase = document.createElement('input');
    phrase.type = 'text';
    phrase.value = cmd.phrase;
    phrase.addEventListener('change', () => {
      const p = normalisePhrase(phrase.value);
      if (p) cmd.phrase = p;
      persistVoice();
    });
    const del = document.createElement('button');
    del.className = 'icon-x';
    del.textContent = '✕';
    del.title = 'Remove';
    del.addEventListener('click', () => {
      voiceSettings = { ...voiceSettings, commands: voiceSettings.commands.filter((c) => c !== cmd) };
      persistVoice();
    });
    head.append(phrase, del);
    const sel = document.createElement('select');
    fillActionOptions(sel, cmd.target, true);
    sel.addEventListener('change', () => {
      cmd.target = sel.value as VoiceTarget;
      persistVoice();
    });
    row.append(head, sel);
    voiceListEl.appendChild(row);
  }
}

voiceBtn.addEventListener('click', () => {
  if (voice.isRunning) voice.stop();
  else void voice.start(voiceSettings);
});

wakeCheck.addEventListener('change', () => {
  voiceSettings = { ...voiceSettings, wakeWord: wakeCheck.checked };
  persistVoice();
  if (voice.isRunning) voiceStatusEl.textContent = wakeCheck.checked ? 'Listening — say “computer …” then a command.' : 'Listening for commands.';
});

addVoiceBtn.addEventListener('click', () => {
  const phrase = normalisePhrase(newPhraseEl.value);
  if (!phrase) return;
  const target = newTargetEl.value as VoiceTarget;
  const others = voiceSettings.commands.filter((c) => normalisePhrase(c.phrase) !== phrase);
  voiceSettings = { ...voiceSettings, commands: [...others, { phrase, target } as VoiceCommand] };
  newPhraseEl.value = '';
  persistVoice();
});
newPhraseEl.addEventListener('keydown', (e) => e.key === 'Enter' && addVoiceBtn.click());

// --- Settings panel ------------------------------------------------------------------

function applySettings(next: GestureSettings): void {
  settings = next;
  saveSettings(settings);
  engine.updateSettings(settings);
  stageEl.classList.toggle('mirror', settings.mirror);
  modeTouchBtn.classList.toggle('on', settings.pointerMode === 'touchpad');
  modeRelBtn.classList.toggle('on', settings.pointerMode === 'relative');
  modeAbsBtn.classList.toggle('on', settings.pointerMode === 'absolute');
  modeHintEl.textContent = MODE_HINT[settings.pointerMode];
  padRow.classList.toggle('hidden', settings.pointerMode !== 'touchpad');
  padRange.value = String(0.43 - settings.padMargin);
  padVal.textContent = `${Math.round((1 - 2 * settings.padMargin) * 100)}%`;
  speedRange.value = String(settings.sensitivity);
  speedVal.textContent = `${settings.sensitivity.toFixed(1)}×`;
  smoothRange.value = String(settings.smoothing);
  smoothVal.textContent = `${Math.round(settings.smoothing * 100)}%`;
  mirrorCheck.checked = settings.mirror;
}

toggleBtn.addEventListener('click', () => {
  if (running) stopCamera();
  else void startCamera();
});
pauseBtn.addEventListener('click', () => setPaused(!paused));

pinBtn.addEventListener('click', () => {
  pinned = !pinned;
  pinBtn.classList.toggle('on', pinned);
  window.camControl.setAlwaysOnTop(pinned);
});

miniBtn.addEventListener('click', () => {
  mini = !mini;
  miniBtn.classList.toggle('on', mini);
  appEl.classList.toggle('mini', mini);
  if (mini) {
    pinned = true;
    pinBtn.classList.add('on');
  }
  window.camControl.setMini(mini);
});

cameraSelect.addEventListener('change', () => {
  localStorage.setItem(CAMERA_KEY, cameraSelect.value);
  if (running) void startCamera();
});

modeTouchBtn.addEventListener('click', () => applySettings({ ...settings, pointerMode: 'touchpad' }));
modeRelBtn.addEventListener('click', () => applySettings({ ...settings, pointerMode: 'relative' }));
modeAbsBtn.addEventListener('click', () => applySettings({ ...settings, pointerMode: 'absolute' }));
padRange.addEventListener('input', () => applySettings({ ...settings, padMargin: 0.43 - Number(padRange.value) }));
speedRange.addEventListener('input', () => applySettings({ ...settings, sensitivity: Number(speedRange.value) }));
smoothRange.addEventListener('input', () => applySettings({ ...settings, smoothing: Number(smoothRange.value) }));
mirrorCheck.addEventListener('change', () => applySettings({ ...settings, mirror: mirrorCheck.checked }));
resetBtn.addEventListener('click', () => {
  applySettings(DEFAULT_SETTINGS);
  voiceSettings = DEFAULT_VOICE;
  wakeCheck.checked = voiceSettings.wakeWord;
  persistVoice();
});

window.camControl.onTogglePause(() => setPaused(!paused));

// --- Boot -------------------------------------------------------------------------------

// Gesture → action mapping for the built-in two-hand / swipe gestures stays in the shared
// settings; it is edited from the phone-style sheet there. Surface it here too.
function renderBuiltInActions(): void {
  const host = document.getElementById('builtinActions');
  if (!host) return;
  host.innerHTML = '';
  for (const g of GESTURE_ORDER) {
    const info = GESTURE_INFO[g];
    const row = document.createElement('div');
    row.className = 'gesture-row';
    const head = document.createElement('div');
    head.className = 'gesture-head';
    head.textContent = `${info.icon}  ${info.label}`;
    const sel = document.createElement('select');
    fillActionOptions(sel, settings.actions[g], false);
    sel.addEventListener('change', () =>
      applySettings({ ...settings, actions: { ...settings.actions, [g]: sel.value as ActionId } }),
    );
    row.append(head, sel);
    host.appendChild(row);
  }
}

fillActionOptions(newTargetEl, 'maximize', true);
wakeCheck.checked = voiceSettings.wakeWord;
applySettings(settings);
renderCustomList();
renderVoiceList();
renderBuiltInActions();
updateLearnEnabled();
void populateCameras();
if (localStorage.getItem(VOICE_ON_KEY)) void voice.start(voiceSettings);
