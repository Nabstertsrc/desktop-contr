import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { InputEvent } from '@shared/protocol';
import type { HandLandmarkerResult } from '@mediapipe/tasks-vision';
import { HandTracker, HAND_CONNECTIONS } from '../gestures/tracker';
import { GestureEngine, type EngineMode, type EngineStatus } from '../gestures/engine';
import type { HandFrame } from '../gestures/classify';
import { loadSettings, saveSettings, type GestureSettings } from '../gestures/settings';
import GestureSettingsPanel from './GestureSettings';

const MODE_LABEL: Record<EngineMode, string> = {
  idle: 'Show your hand',
  move: '✋ Moving',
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

function toFrames(r: HandLandmarkerResult): HandFrame[] {
  const out: HandFrame[] = [];
  for (let i = 0; i < r.landmarks.length; i++) {
    const world = r.worldLandmarks[i];
    if (!world || world.length < 21) continue;
    out.push({ image: r.landmarks[i], world });
  }
  return out;
}

function draw(canvas: HTMLCanvasElement, r: HandLandmarkerResult, w: number, h: number, active: boolean) {
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, w, h);
  const lw = Math.max(2, w / 160);
  for (const lm of r.landmarks) {
    ctx.strokeStyle = active ? 'rgba(14,143,227,0.95)' : 'rgba(148,163,180,0.9)';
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
    // Highlight thumb & index tips (the pinch points).
    ctx.fillStyle = '#22c55e';
    for (const i of [4, 8]) {
      ctx.beginPath();
      ctx.arc(lm[i].x * w, lm[i].y * h, lw * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/**
 * Camera-based hand-gesture control. Shows a small picture-in-picture camera
 * preview with the tracked hand skeleton and a live status chip.
 */
export default function HandControl({
  sendInput,
  onClose,
}: {
  sendInput: (e: InputEvent) => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<GestureEngine | null>(null);
  const trackerRef = useRef<HandTracker | null>(null);
  const sendRef = useRef(sendInput);
  sendRef.current = sendInput;

  const [settings, setSettings] = useState<GestureSettings>(loadSettings);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const [phase, setPhase] = useState<'loading' | 'running' | 'error' | 'stopped'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<EngineStatus>({ hands: 0, mode: 'idle', pose: 'none' });
  const [toast, setToast] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [restartKey, setRestartKey] = useState(0);
  const toastTimer = useRef<number | null>(null);

  const updateSettings = (s: GestureSettings) => {
    setSettings(s);
    saveSettings(s);
    engineRef.current?.updateSettings(s);
  };

  // Create the gesture engine once.
  if (!engineRef.current) {
    engineRef.current = new GestureEngine(settings, {
      send: (e) => sendRef.current(e),
      onAction: (text) => {
        setToast(text);
        if (toastTimer.current) window.clearTimeout(toastTimer.current);
        toastTimer.current = window.setTimeout(() => setToast(null), 1600);
        try {
          navigator.vibrate?.(30);
        } catch {
          /* ignore */
        }
      },
    });
  }

  // Start / restart the camera + tracker.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let cancelled = false;
    let lastKey = '';
    setPhase('loading');
    setError(null);

    const tracker = new HandTracker(
      video,
      (result, aspect, t) => {
        const engine = engineRef.current!;
        const st = engine.process(toFrames(result), aspect, t);
        const key = `${st.hands}|${st.mode}|${st.pose}`;
        if (key !== lastKey) {
          lastKey = key;
          setStatus(st);
        }
        const canvas = canvasRef.current;
        if (canvas && settingsRef.current.showPreview) {
          draw(canvas, result, video.videoWidth, video.videoHeight, st.mode !== 'paused' && st.mode !== 'idle');
        }
      },
      () => {
        if (!cancelled) setPhase('stopped');
      },
    );
    trackerRef.current = tracker;

    tracker
      .start(settings.camera)
      .then(() => {
        if (cancelled) tracker.stop();
        else setPhase('running');
      })
      .catch((e: Error) => {
        if (cancelled) return;
        const name = (e as { name?: string }).name;
        setError(
          name === 'NotAllowedError'
            ? 'Camera permission denied. Allow camera access for this app and try again.'
            : name === 'NotFoundError'
              ? 'No camera found on this device.'
              : `Could not start hand tracking: ${e.message}`,
        );
        setPhase('error');
      });

    return () => {
      cancelled = true;
      tracker.stop();
      engineRef.current?.reset();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.camera, restartKey]);

  // Pause tracking while the app is in the background; resume on return.
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'visible' && phase === 'stopped') setRestartKey((k) => k + 1);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [phase]);

  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    },
    [],
  );

  const label =
    phase === 'loading'
      ? 'Starting camera…'
      : phase === 'error'
        ? 'Camera error'
        : phase === 'stopped'
          ? 'Camera stopped'
          : MODE_LABEL[status.mode];

  return (
    <>
      <div
        className={`hand-pip ${settings.showPreview ? '' : 'compact'} ${settings.mirror ? 'mirror' : ''}`}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="hand-pip-media">
          <video ref={videoRef} playsInline muted />
          <canvas ref={canvasRef} />
          {phase === 'loading' && <div className="hand-pip-overlay"><div className="spinner" /></div>}
        </div>
        <div className="hand-pip-bar">
          <span className={`hand-status ${status.hands > 0 && phase === 'running' ? 'live' : ''}`}>{label}</span>
          {(phase === 'stopped' || phase === 'error') && (
            <button className="pip-btn" onClick={() => setRestartKey((k) => k + 1)} aria-label="Restart camera">
              ↻
            </button>
          )}
          <button className="pip-btn" onClick={() => setShowSettings(true)} aria-label="Gesture settings">
            ⚙
          </button>
          <button className="pip-btn" onClick={onClose} aria-label="Turn off hand control">
            ✕
          </button>
        </div>
        {error && <div className="hand-error">{error}</div>}
      </div>

      {toast && <div className="gesture-toast">{toast}</div>}

      {showSettings &&
        createPortal(
          <GestureSettingsPanel settings={settings} onChange={updateSettings} onClose={() => setShowSettings(false)} />,
          document.body,
        )}
    </>
  );
}
