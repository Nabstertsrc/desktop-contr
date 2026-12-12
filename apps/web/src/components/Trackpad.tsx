import { useRef } from 'react';
import type { InputEvent } from '@shared/protocol';

/** Cursor pixels per finger pixel. */
const SENSITIVITY = 2;
/** Finger movement (px) that distinguishes a "tap" from a "move". */
const TAP_THRESHOLD = 6;
/** Hold this long (without moving) to start a drag. */
const LONG_PRESS_MS = 400;
/** Finger pixels per scroll notch (smaller = more sensitive). */
const SCROLL_NOTCH_PX = 10;

interface PointerState {
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  moved: boolean;
  dragging: boolean;
}

/**
 * Relative trackpad: the cursor moves by finger delta (no absolute jumping),
 * tap = left click, hold-then-drag = drag, two fingers = scroll.
 */
export default function Trackpad({ sendInput }: { sendInput: (e: InputEvent) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, PointerState>());
  const longPressTimer = useRef<number | null>(null);
  const twoFinger = useRef(false);
  const lastCenter = useRef<{ x: number; y: number } | null>(null);
  const scrollAccum = useRef({ x: 0, y: 0 });

  const clearLongPress = () => {
    if (longPressTimer.current !== null) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const center = () => {
    const pts = [...pointers.current.values()];
    return { x: (pts[0].lastX + pts[1].lastX) / 2, y: (pts[0].lastY + pts[1].lastY) / 2 };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    el.current!.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, {
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      moved: false,
      dragging: false,
    });

    if (pointers.current.size === 1) {
      longPressTimer.current = window.setTimeout(() => {
        const p = pointers.current.get(e.pointerId);
        if (p && !p.moved) {
          // Hold -> begin drag (left button down).
          p.dragging = true;
          sendInput({ kind: 'mouse', action: 'down', button: 0 });
        }
        longPressTimer.current = null;
      }, LONG_PRESS_MS);
    } else if (pointers.current.size === 2) {
      clearLongPress();
      // Cancel any in-progress drag from the first finger.
      for (const pp of pointers.current.values()) {
        if (pp.dragging) {
          pp.dragging = false;
          sendInput({ kind: 'mouse', action: 'up', button: 0 });
        }
        pp.moved = true; // suppress tap/click on release
      }
      twoFinger.current = true;
      lastCenter.current = center();
      scrollAccum.current = { x: 0, y: 0 };
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const p = pointers.current.get(e.pointerId);
    if (!p) return;

    if (pointers.current.size === 1 && !twoFinger.current) {
      const dx = e.clientX - p.lastX;
      const dy = e.clientY - p.lastY;
      p.lastX = e.clientX;
      p.lastY = e.clientY;

      if (!p.moved && (Math.abs(e.clientX - p.startX) > TAP_THRESHOLD || Math.abs(e.clientY - p.startY) > TAP_THRESHOLD)) {
        p.moved = true;
        clearLongPress();
      }

      if (p.dragging || p.moved) {
        const mx = Math.round(dx * SENSITIVITY);
        const my = Math.round(dy * SENSITIVITY);
        if (mx !== 0 || my !== 0) {
          sendInput({ kind: 'mouse', action: 'move', dx: mx, dy: my });
        }
      }
    } else if (pointers.current.size === 2) {
      p.lastX = e.clientX;
      p.lastY = e.clientY;
      const c = center();
      if (lastCenter.current) {
        // fingers up => scroll up
        const ddy = lastCenter.current.y - c.y;
        const ddx = lastCenter.current.x - c.x;
        lastCenter.current = c;

        scrollAccum.current.y += ddy;
        scrollAccum.current.x += ddx;

        const sy = Math.trunc(scrollAccum.current.y / SCROLL_NOTCH_PX);
        const sx = Math.trunc(scrollAccum.current.x / SCROLL_NOTCH_PX);
        if (sy !== 0) {
          sendInput({ kind: 'mouse', action: 'scroll', dy: sy });
          scrollAccum.current.y -= sy * SCROLL_NOTCH_PX;
        }
        if (sx !== 0) {
          sendInput({ kind: 'mouse', action: 'scroll', dx: sx });
          scrollAccum.current.x -= sx * SCROLL_NOTCH_PX;
        }
      }
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const p = pointers.current.get(e.pointerId);
    pointers.current.delete(e.pointerId);
    clearLongPress();

    if (pointers.current.size === 0) {
      if (p && !twoFinger.current) {
        if (p.dragging) {
          sendInput({ kind: 'mouse', action: 'up', button: 0 });
        } else if (!p.moved) {
          // Tap -> left click.
          sendInput({ kind: 'mouse', action: 'down', button: 0 });
          sendInput({ kind: 'mouse', action: 'up', button: 0 });
        }
      }
      twoFinger.current = false;
      lastCenter.current = null;
      scrollAccum.current = { x: 0, y: 0 };
    }
  };

  return (
    <div
      ref={el}
      className="trackpad"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onContextMenu={(e) => e.preventDefault()}
    >
      <span className="trackpad-hint">Move to move · tap to click · hold + drag to drag · two fingers to scroll</span>
    </div>
  );
}
