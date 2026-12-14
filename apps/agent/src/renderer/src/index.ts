import { RemoteSession } from '@shared/rtc';
import { generatePairingCode } from '@shared/pairing';
import type { DisplayInfo } from '@shared/protocol';

const codeEl = document.getElementById('code')!;
const statusEl = document.getElementById('status')!;
const startBtn = document.getElementById('start') as HTMLButtonElement;
const minimizeBtn = document.getElementById('minimize') as HTMLButtonElement;
const previewEl = document.getElementById('preview') as HTMLVideoElement;
const signalingUrlEl = document.getElementById('signalingUrl') as HTMLInputElement;

const SIGNALING_STORAGE_KEY = 'desktop-contr.signalingUrl';

let session: RemoteSession | null = null;
let localStream: MediaStream | null = null;
let stopped = false;
let reconnectTimer: number | null = null;

const pairingCode = generatePairingCode();
codeEl.textContent = pairingCode;

// Pre-fill the signaling URL from a saved value, else the environment default.
window.agent.getConfig().then((cfg) => {
  const DEFAULT = cfg.signalingUrl ?? 'wss://desktop-contr-signaling.onrender.com';
  const saved = localStorage.getItem(SIGNALING_STORAGE_KEY);
  // Ignore a previously-saved localhost default.
  const validSaved = saved && saved !== 'ws://localhost:8787' ? saved : null;
  signalingUrlEl.value = validSaved ?? DEFAULT;
});

function getSignalingUrl(): string {
  return signalingUrlEl.value.trim() || 'wss://desktop-contr-signaling.onrender.com';
}

function setStatus(text: string): void {
  statusEl.textContent = text;
}

async function captureDisplay(id: string, width: number, height: number): Promise<MediaStream> {
  console.log(`[renderer] getUserMedia for display id=${id} ${width}x${height}`);
  return navigator.mediaDevices.getUserMedia({
    video: {
      mandatory: {
        chromeMediaSource: 'desktop',
        chromeMediaSourceId: id,
        maxWidth: width,
        maxHeight: height,
        maxFrameRate: 30,
      },
    },
  } as unknown as MediaStreamConstraints);
}

function buildIceServers(turn: { urls?: string; username?: string; credential?: string }): RTCIceServer[] {
  const servers: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];
  if (turn.urls) {
    servers.push({ urls: turn.urls, username: turn.username, credential: turn.credential });
  }
  return servers;
}

async function beginSession(stream: MediaStream, layout: DisplayInfo[]): Promise<RemoteSession> {
  const cfg = await window.agent.getConfig();
  const signalingUrl = getSignalingUrl();
  localStorage.setItem(SIGNALING_STORAGE_KEY, signalingUrl);
  const s = new RemoteSession(
    'host',
    {
      signalingUrl,
      sessionId: pairingCode,
      layout,
      iceServers: buildIceServers(cfg.turn),
    },
    {
      onInput: (evt) => window.agent.inject(evt),
      onConnected: () => {
        window.agent.keepAwake(true);
        setStatus('Connected — you are being controlled');
      },
      onDisconnected: () => {
        window.agent.keepAwake(false);
        setStatus('Disconnected. Waiting for a new client…');
      },
      onSignalingClosed: () => handleSignalingDrop(stream, layout),
      onRejected: (_code, message) => setStatus('Rejected: ' + message),
      onError: (e) => setStatus('Error: ' + e.message),
    },
  );
  await s.start(stream);
  return s;
}

function handleSignalingDrop(stream: MediaStream, layout: DisplayInfo[]): void {
  if (stopped || reconnectTimer !== null) return;
  setStatus('Lost signaling. Reconnecting…');

  const attempt = async () => {
    reconnectTimer = null;
    if (stopped) return;
    try {
      session?.close();
      session = await beginSession(stream, layout);
      setStatus('Waiting for a client…');
    } catch {
      if (!stopped) {
        setStatus('Reconnecting…');
        reconnectTimer = window.setTimeout(() => void attempt(), 3000);
      }
    }
  };

  reconnectTimer = window.setTimeout(() => void attempt(), 2000);
}

function stopSession(): void {
  stopped = true;
  if (reconnectTimer !== null) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  window.agent.keepAwake(false);
  session?.close();
  session = null;
  localStream?.getTracks().forEach((t) => t.stop());
  localStream = null;
  previewEl.srcObject = null;
  startBtn.textContent = 'Start session';
  setStatus('Stopped');
}

startBtn.addEventListener('click', async () => {
  if (session) {
    stopSession();
    return;
  }

  startBtn.disabled = true;
  try {
    stopped = false;
    setStatus('Capturing screen…');
    console.log('[renderer] start: getting displays');
    const displays = await window.agent.getDisplays();
    console.log('[renderer] start: got', displays.length, 'display(s)');
    if (displays.length === 0) throw new Error('No displays found to capture');

    // Capture every monitor and combine their video tracks into one stream.
    const stream = new MediaStream();
    for (const d of displays) {
      const s = await captureDisplay(d.id, d.width, d.height);
      s.getVideoTracks().forEach((t) => stream.addTrack(t));
    }
    localStream = stream;
    console.log('[renderer] start: captured video, tracks=', stream.getVideoTracks().length);

    // System audio capture is intentionally disabled: getUserMedia for desktop
    // audio hangs/blocks the renderer on Windows. Video-only for now.

    // Preview the primary (left-most) monitor only.
    if (stream.getVideoTracks().length > 0) {
      previewEl.srcObject = new MediaStream([stream.getVideoTracks()[0]]);
    }

    const layout: DisplayInfo[] = displays.map(({ x, y, width, height }) => ({ x, y, width, height }));

    setStatus('Connecting to signaling server…');
    session = await beginSession(stream, layout);
    setStatus(`Waiting for a client… (${displays.length} display${displays.length === 1 ? '' : 's'})`);
    startBtn.textContent = 'Stop';
    startBtn.disabled = false;
  } catch (err) {
    setStatus('Error: ' + (err as Error).message);
    startBtn.disabled = false;
  }
});

minimizeBtn.addEventListener('click', () => window.agent.minimize());

// Forward PC text-input focus changes to the client (auto-open keyboard).
window.agent.onFocusChanged((editing) => {
  if (session) {
    session.sendControl({ kind: 'focus', editing });
  }
});

// Forward fullscreen (game) detection to the client (auto-switch to gamepad).
window.agent.onGameChanged((active) => {
  if (session) {
    session.sendControl({ kind: 'game', active });
  }
});
