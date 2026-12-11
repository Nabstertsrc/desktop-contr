import { useRef } from 'react';
import type { InputEvent } from '@shared/protocol';

interface PointerState {
  x: number;
  y: number;
  startX: number;
  startY: number;
  moved: boolean;
}

/**
 * Touch surface overlaid on the video. One finger = absolute pointer
 * (tap to click, long-press for right click). Two fingers = scroll.
 */
export default function Trackpad({ sendInput }: { sendInput: (e: InputEvent) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, PointerState>());
  const longPressTimer = useRef<number | null>(null);
  const leftDown = useRef(false);
  const twoFinger = useRef(false);
  const lastCenter = useRef<{ x: number; y: number } | null>(null);

  const norm = (clientX: number, clientY: number) => {
    const rect = el.current!.getBoundingClientRect();
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    return {
      x: clamp((clientX - rect.left) / rect.width),
      y: clamp((clientY - rect.top) / rect.height),
    };
  };

  const clearLongPress = () => {
    if (longPressTimer.current !== null) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const center = () => {
    const pts = [...pointers.current.values()];
    return { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    el.current!.setPointerCapture(e.pointerId);
    const p = norm(e.clientX, e.clientY);
    pointers.current.set(e.pointerId, {
      x: p.x,
      y: p.y,
      startX: p.x,
      startY: p.y,
      moved: false,
    });

    if (pointers.current.size === 1) {
      leftDown.current = true;
      sendInput({ kind: 'mouse', action: 'down', button: 0 });
      sendInput({ kind: 'mouse', action: 'move', x: p.x, y: p.y });
      longPressTimer.current = window.setTimeout(() => {
        // Long press -> right click (release the left button first).
        if (leftDown.current) {
          sendInput({ kind: 'mouse', action: 'up', button: 0 });
          leftDown.current = false;
        }
        sendInput({ kind: 'mouse', action: 'down', button: 2 });
        sendInput({ kind: 'mouse', action: 'up', button: 2 });
        longPressTimer.current = null;
      }, 500);
    } else if (pointers.current.size === 2) {
      clearLongPress();
      if (leftDown.current) {
        sendInput({ kind: 'mouse', action: 'up', button: 0 });
        leftDown.current = false;
      }
      twoFinger.current = true;
      lastCenter.current = center();
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const p = pointers.current.get(e.pointerId);
    if (!p) return;
    const n = norm(e.clientX, e.clientY);

    if (pointers.current.size === 1 && !twoFinger.current) {
      if (Math.abs(n.x - p.startX) > 0.02 || Math.abs(n.y - p.startY) > 0.02) {
        p.moved = true;
        clearLongPress();
      }
      p.x = n.x;
      p.y = n.y;
      sendInput({ kind: 'mouse', action: 'move', x: n.x, y: n.y });
    } else if (pointers.current.size === 2 && twoFinger.current) {
      p.x = n.x;
      p.y = n.y;
      if (lastCenter.current) {
        const c = center();
        const dypx = (lastCenter.current.y - c.y) * 6; // fingers up => scroll up
        const dxpx = (lastCenter.current.x - c.x) * 6;
        if (Math.abs(dypx) >= 1) {
          sendInput({ kind: 'mouse', action: 'scroll', dy: Math.max(-3, Math.min(3, Math.round(dypx))) });
        }
        if (Math.abs(dxpx) >= 1) {
          sendInput({ kind: 'mouse', action: 'scroll', dx: Math.max(-3, Math.min(3, Math.round(dxpx))) });
        }
        lastCenter.current = c;
      }
    }
  };

  const endPointer = (e: React.PointerEvent) => {
    const p = pointers.current.get(e.pointerId);
    pointers.current.delete(e.pointerId);

    if (pointers.current.size === 0) {
      clearLongPress();
      if (!twoFinger.current) {
        if (leftDown.current) {
          sendInput({ kind: 'mouse', action: 'up', button: 0 });
          leftDown.current = false;
        }
      }
      twoFinger.current = false;
      lastCenter.current = null;
    } else if (pointers.current.size === 1 && twoFinger.current) {
      // Dropped from two fingers to one: cancel the scroll gesture.
      twoFinger.current = false;
      lastCenter.current = null;
      if (p) {
        leftDown.current = true;
        sendInput({ kind: 'mouse', action: 'down', button: 0 });
      }
    }
  };

  return (
    <div
      ref={el}
      className="trackpad"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endPointer}
      onPointerCancel={endPointer}
    >
      <span className="trackpad-hint">Tap to click · hold for right-click · two fingers to scroll</span>
    </div>
  );
}
