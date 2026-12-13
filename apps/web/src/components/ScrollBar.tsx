import { useRef } from 'react';
import type { InputEvent } from '@shared/protocol';

let audioCtx: AudioContext | null = null;

function ensureAudio(): AudioContext | null {
  try {
    if (!audioCtx) audioCtx = new AudioContext();
    if (audioCtx.state === 'suspended') void audioCtx.resume();
    return audioCtx;
  } catch {
    return null;
  }
}

function playTick() {
  const ctx = ensureAudio();
  if (!ctx) return;
  try {
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = 1900;
    gain.gain.setValueAtTime(0.05, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.045);
  } catch {
    /* ignore */
  }
}

const NOTCH_PX = 12; // drag pixels per scroll notch
const TICK_INTERVAL_MS = 55;

/** A vertical "mouse wheel" on the side — drag to scroll, with animation + sound. */
export default function ScrollBar({ sendInput }: { sendInput: (e: InputEvent) => void }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const lastY = useRef(0);
  const accum = useRef(0);
  const thumbOffset = useRef(0);
  const lastTick = useRef(0);

  const onPointerDown = (e: React.PointerEvent) => {
    dragging.current = true;
    lastY.current = e.clientY;
    accum.current = 0;
    ensureAudio();
    trackRef.current!.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragging.current) return;
    const dy = lastY.current - e.clientY; // drag up => scroll up
    lastY.current = e.clientY;
    accum.current += dy;

    const notches = Math.trunc(accum.current / NOTCH_PX);
    if (notches !== 0) {
      sendInput({ kind: 'mouse', action: 'scroll', dy: notches });
      accum.current -= notches * NOTCH_PX;

      thumbOffset.current = Math.max(-34, Math.min(34, thumbOffset.current - dy * 1.5));
      if (thumbRef.current) {
        thumbRef.current.style.marginTop = `${thumbOffset.current}px`;
        thumbRef.current.classList.remove('active');
        void thumbRef.current.offsetWidth;
        thumbRef.current.classList.add('active');
      }

      const now = Date.now();
      if (now - lastTick.current > TICK_INTERVAL_MS) {
        lastTick.current = now;
        playTick();
      }
    }
  };

  const onPointerUp = () => {
    dragging.current = false;
    accum.current = 0;
    thumbOffset.current = 0;
    if (thumbRef.current) thumbRef.current.style.marginTop = '';
  };

  return (
    <div
      ref={trackRef}
      className="scrollbar"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onContextMenu={(e) => e.preventDefault()}
    >
      <span className="scrollbar-arrow">▲</span>
      <div className="scrollbar-track">
        <div className="scrollbar-thumb" ref={thumbRef} />
      </div>
      <span className="scrollbar-arrow">▼</span>
    </div>
  );
}
