import type { ActionId } from './actions';

/** Configurable gestures (the built-in move/click/drag/scroll are fixed). */
export type GestureId = 'spread' | 'together' | 'swipeLeft' | 'swipeRight' | 'thumbsUp' | 'fistHold';

export const GESTURE_INFO: Record<GestureId, { icon: string; label: string; hint: string }> = {
  spread: { icon: '🙌↔', label: 'Both hands move apart', hint: 'Show both open hands, then pull them apart' },
  together: { icon: '🙌→←', label: 'Both hands come together', hint: 'Show both hands apart, then bring them together' },
  swipeLeft: { icon: '3️⃣←', label: 'Three-finger swipe left', hint: 'Index + middle + ring up, flick left' },
  swipeRight: { icon: '3️⃣→', label: 'Three-finger swipe right', hint: 'Index + middle + ring up, flick right' },
  thumbsUp: { icon: '👍', label: 'Thumbs up (hold)', hint: 'Hold a thumbs-up for about half a second' },
  fistHold: { icon: '✊', label: 'Fist (hold 1.2 s)', hint: 'Hold a closed fist still' },
};

export interface GestureSettings {
  /** touchpad = index fingertip maps onto a "touch area" like a touchscreen; relative = trackpad-style motion; absolute = whole camera frame maps to the screen. */
  pointerMode: 'touchpad' | 'relative' | 'absolute';
  /** Touch-area inset from the camera frame edges (0.05 = large area, 0.3 = small). */
  padMargin: number;
  /** Cursor speed multiplier (0.3 – 3). */
  sensitivity: number;
  /** 0 = raw/responsive, 1 = very smooth. */
  smoothing: number;
  /** Flip left/right (on for the front/selfie camera). */
  mirror: boolean;
  camera: 'user' | 'environment';
  showPreview: boolean;
  actions: Record<GestureId, ActionId>;
}

export const DEFAULT_SETTINGS: GestureSettings = {
  pointerMode: 'touchpad',
  // 0.26 inset = 48% central box so small hand movements reach every corner of the screen.
  padMargin: 0.26,
  sensitivity: 1.2,
  smoothing: 0.25,
  mirror: true,
  camera: 'user',
  showPreview: true,
  actions: {
    spread: 'maximize',
    together: 'closeWindow',
    swipeLeft: 'back',
    swipeRight: 'forward',
    thumbsUp: 'playPause',
    fistHold: 'none',
  },
};

const KEY = 'desktop-contr.gesture-settings';

export function loadSettings(): GestureSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<GestureSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      actions: { ...DEFAULT_SETTINGS.actions, ...(parsed.actions ?? {}) },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(s: GestureSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
}
