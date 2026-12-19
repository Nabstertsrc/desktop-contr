import type { InputEvent } from '@shared/protocol';
import { OneEuroFilter } from './oneEuro';
import { classifyHand, palmAnchor, palmSizeImg, type HandFrame, type Pose } from './classify';
import { actionLabel, isRepeatable, runAction } from './actions';
import { CustomMatcher, type CustomGesture } from './custom';
import { GESTURE_INFO, type GestureId, type GestureSettings } from './settings';

/** Pinch enters below this many palm-lengths, releases above PINCH_OFF (hysteresis). */
const PINCH_ON = 0.33;
const PINCH_OFF = 0.5;
/** A pinch released sooner than this (and without moving) is a click. */
const CLICK_MS = 380;
/** Holding a pinch longer than this (or moving it) starts a drag. */
const DRAG_HOLD_MS = 380;
const DRAG_MOVE_UNITS = 0.035;
/** Freeze the cursor briefly after a click so a double-pinch lands on the same spot. */
const CLICK_FREEZE_MS = 180;
/** Base cursor pixels per frame-height of hand travel. */
const BASE_GAIN = 1500;
/** Precision ("point") pose speed factor. */
const PRECISION = 0.45;
/** Scroll: frame-heights of hand travel per wheel notch. */
const SCROLL_NOTCH = 0.022;
/** Swipe: horizontal travel (frame heights) within SWIPE_WINDOW_MS. */
const SWIPE_DIST = 0.15;
const SWIPE_WINDOW_MS = 700;
const HOLD_MS: Partial<Record<Pose, number>> = { thumbsUp: 600, fist: 1200 };
/** Frames a new pose must persist before it is adopted (debounce). */
const POSE_FRAMES = 2;
/** Two-hand distance change (in palm lengths) to trigger spread/together. */
const TWO_HAND_DELTA = 1.7;
const TWO_HAND_DELTA_REPEAT = 0.75;
const TWO_HAND_WINDOW_MS = 1000;
const TWO_HAND_SETTLE_MS = 250;
/** Touchpad mode: freeze the cursor briefly only right before a deliberate pinch. */
const PINCH_APPROACH = 0.52;
/** Learned gestures: frames a match must persist before it counts. */
const CUSTOM_STABLE_FRAMES = 3;
const CUSTOM_LOST_FRAMES = 4;
const CUSTOM_REPEAT_MS = 500;

export type EngineMode =
  | 'idle'
  | 'move'
  | 'precision'
  | 'pinch'
  | 'drag'
  | 'rightClick'
  | 'scroll'
  | 'swipe'
  | 'paused'
  | 'hold'
  | 'twoHands'
  | 'custom';

export interface EngineStatus {
  hands: number;
  mode: EngineMode;
  pose: Pose | 'pinch' | 'pinchMiddle' | 'none';
  /** Name of the learned gesture currently held (mode === 'custom'). */
  custom?: string;
}

export interface EngineCallbacks {
  send: (e: InputEvent) => void;
  /** Fired when a gesture triggers an action (for on-screen feedback). */
  onAction?: (text: string) => void;
}

export class GestureEngine {
  private fx = new OneEuroFilter();
  private fy = new OneEuroFilter();
  private prev: { x: number; y: number } | null = null;
  private prevT = 0;
  private carry = { x: 0, y: 0 };
  private lastAbs: { x: number; y: number } | null = null;

  private pose: Pose = 'other';
  private candidate: Pose = 'other';
  private candidateFrames = 0;
  private poseSince = 0;

  private pinched = false;
  private pinchStart = 0;
  private pinchAnchor = { x: 0, y: 0 };
  private dragging = false;
  private pinchedMiddle = false;
  private freezeUntil = 0;

  private scrollPrevY: number | null = null;
  private scrollPrevX: number | null = null;
  private scrollAccum = 0;
  private scrollAccumX = 0;

  // Learned (custom) gestures.
  private matcher = new CustomMatcher();
  private customGesture: CustomGesture | null = null;
  private customFrames = 0;
  private customMiss = 0;
  private customSince = 0;
  private customLast = 0;
  private customFired = false;
  private customActive = false;
  private swipeStart: { x: number; t: number } | null = null;
  private swipeFired = false;
  private holdFired = false;

  private twoFrames = 0;
  private oneFrames = 0;
  private twoMode = false;
  private twoSince = 0;
  private twoSamples: { t: number; r: number }[] = [];
  private twoCooldownUntil = 0;

  private lastSeen = 0;

  constructor(
    private settings: GestureSettings,
    private cb: EngineCallbacks,
  ) {
    this.applySmoothing();
  }

  updateSettings(s: GestureSettings): void {
    const modeChanged = s.pointerMode !== this.settings.pointerMode;
    this.settings = s;
    this.applySmoothing();
    if (modeChanged) this.resetMotion();
  }

  /** Replace the set of learned gestures to match against. */
  setCustomGestures(list: CustomGesture[]): void {
    this.matcher.set(list);
    this.customGesture = null;
    this.customFrames = 0;
    this.customActive = false;
  }

  private applySmoothing(): void {
    // Low-latency One Euro tuning: smooth when still, high beta = near-zero lag when moving.
    const minCutoff = 4.5 - this.settings.smoothing * 3.5; // 4.5 Hz … 1.0 Hz
    const beta = 24 - this.settings.smoothing * 14; // 24 … 10
    for (const f of [this.fx, this.fy]) {
      f.minCutoff = minCutoff;
      f.beta = beta;
    }
  }

  /** Release anything held (e.g. when tracking stops). */
  reset(): void {
    if (this.dragging) this.cb.send({ kind: 'mouse', action: 'up', button: 0 });
    this.dragging = false;
    this.pinched = false;
    this.pinchedMiddle = false;
    this.twoMode = false;
    this.twoSamples = [];
    this.customActive = false;
    this.customGesture = null;
    this.customFrames = 0;
    this.resetMotion();
  }

  private resetMotion(): void {
    this.fx.reset();
    this.fy.reset();
    this.prev = null;
    this.carry = { x: 0, y: 0 };
    this.lastAbs = null;
    this.scrollPrevY = null;
    this.scrollPrevX = null;
    this.swipeStart = null;
  }

  private fireCustom(g: CustomGesture): void {
    if (g.action === 'none') return;
    runAction(g.action, this.cb.send);
    this.cb.onAction?.(`✨ ${g.name} → ${actionLabel(g.action)}`);
  }

  /** Matches the hand against learned gestures. Returns the held gesture, or null. */
  private handleCustom(hand: HandFrame, t: number): CustomGesture | null {
    const m = this.matcher.match(hand);
    if (!m) {
      this.customMiss++;
      if (this.customMiss >= CUSTOM_LOST_FRAMES) {
        this.customGesture = null;
        this.customFrames = 0;
        this.customFired = false;
      }
      return this.customGesture && this.customFrames >= CUSTOM_STABLE_FRAMES ? this.customGesture : null;
    }
    this.customMiss = 0;
    if (m.gesture.id !== this.customGesture?.id) {
      this.customGesture = m.gesture;
      this.customSince = t;
      this.customFrames = 1;
      this.customFired = false;
    } else {
      this.customGesture = m.gesture;
      this.customFrames++;
    }
    if (this.customFrames < CUSTOM_STABLE_FRAMES) return null;

    const g = m.gesture;
    if (!this.customFired && t - this.customSince >= g.holdMs) {
      this.customFired = true;
      this.customLast = t;
      this.fireCustom(g);
    } else if (this.customFired && isRepeatable(g.action) && t - this.customLast >= CUSTOM_REPEAT_MS) {
      this.customLast = t;
      this.fireCustom(g);
    }
    return g;
  }

  private fire(g: GestureId): void {
    const id = this.settings.actions[g];
    if (id === 'none') return;
    runAction(id, this.cb.send);
    this.cb.onAction?.(`${GESTURE_INFO[g].icon}  ${actionLabel(id)}`);
  }

  process(hands: HandFrame[], aspect: number, t: number): EngineStatus {
    if (hands.length === 0) {
      if (t - this.lastSeen > 300 && (this.dragging || this.pinched || this.prev)) this.reset();
      this.twoFrames = 0;
      return { hands: 0, mode: 'idle', pose: 'none' };
    }
    this.lastSeen = t;

    // Enter/leave two-hand mode only after a few consistent frames (ghost hands).
    if (hands.length >= 2) {
      this.twoFrames++;
      this.oneFrames = 0;
    } else {
      this.oneFrames++;
      this.twoFrames = 0;
    }
    if (!this.twoMode && this.twoFrames >= 3) {
      this.reset();
      this.twoMode = true;
      this.twoSince = t;
    } else if (this.twoMode && this.oneFrames >= 3) {
      this.twoMode = false;
      this.twoSamples = [];
      this.resetMotion();
    }

    if (this.twoMode && hands.length >= 2) {
      this.processTwoHands(hands[0], hands[1], aspect, t);
      return { hands: 2, mode: 'twoHands', pose: 'none' };
    }
    if (this.twoMode) return { hands: hands.length, mode: 'twoHands', pose: 'none' };

    return this.processOneHand(hands[0], aspect, t);
  }

  // --- Two hands: spread apart / bring together -----------------------------

  private processTwoHands(a: HandFrame, b: HandFrame, aspect: number, t: number): void {
    const pa = palmAnchor(a.image, aspect);
    const pb = palmAnchor(b.image, aspect);
    const palm = (palmSizeImg(a.image, aspect) + palmSizeImg(b.image, aspect)) / 2;
    const r = Math.hypot(pa.x - pb.x, pa.y - pb.y) / Math.max(1e-4, palm);

    this.twoSamples.push({ t, r });
    while (this.twoSamples.length && t - this.twoSamples[0].t > TWO_HAND_WINDOW_MS) this.twoSamples.shift();
    if (t < this.twoCooldownUntil || t - this.twoSince < TWO_HAND_SETTLE_MS) return;

    let minR = Infinity;
    let maxR = -Infinity;
    for (const s of this.twoSamples) {
      minR = Math.min(minR, s.r);
      maxR = Math.max(maxR, s.r);
    }

    const check = (g: GestureId, delta: number, ratioOk: boolean) => {
      const repeat = isRepeatable(this.settings.actions[g]);
      const need = repeat ? TWO_HAND_DELTA_REPEAT : TWO_HAND_DELTA;
      if (delta > need && ratioOk) {
        this.fire(g);
        this.twoCooldownUntil = t + (repeat ? 180 : 1200);
        this.twoSamples = [{ t, r }];
        return true;
      }
      return false;
    };

    if (!check('spread', r - minR, r > minR * 1.3)) check('together', maxR - r, r < maxR / 1.3);
  }

  // --- One hand: pointer, click, drag, scroll, swipe, holds ------------------

  private processOneHand(hand: HandFrame, aspect: number, t: number): EngineStatus {
    const shape = classifyHand(hand, aspect);
    const touch = this.settings.pointerMode === 'touchpad';
    // Touchpad mode tracks the index fingertip (like a finger on a touchscreen);
    // other modes track the palm centre, which is steadier.
    const raw = touch ? { x: hand.image[8].x * aspect, y: hand.image[8].y } : palmAnchor(hand.image, aspect);
    const f = { x: this.fx.filter(raw.x, t), y: this.fy.filter(raw.y, t) };

    // Debounced pose.
    if (shape.pose === this.candidate) this.candidateFrames++;
    else {
      this.candidate = shape.pose;
      this.candidateFrames = 1;
    }
    if (this.candidate !== this.pose && this.candidateFrames >= POSE_FRAMES) {
      this.onPoseExit(this.pose);
      this.pose = this.candidate;
      this.poseSince = t;
      this.onPoseEnter(this.pose, f, t);
    }

    // Learned gestures take priority over the built-in ones (unless mid-click/drag).
    if (this.matcher.count > 0 && !this.pinched && !this.dragging && !this.pinchedMiddle) {
      const held = this.handleCustom(hand, t);
      if (held) {
        if (!this.customActive) {
          this.customActive = true;
          this.resetMotion();
        }
        return { hands: 1, mode: 'custom', pose: 'none', custom: held.name };
      }
      this.customActive = false;
    }

    // Pinches are tracked immediately with hysteresis (they need low latency).
    const pinchNow = this.pinched
      ? shape.pinchIndex < PINCH_OFF
      : shape.pinchIndex < PINCH_ON && shape.indexAway && !this.pinchedMiddle;
    if (pinchNow && !this.pinched) {
      this.pinched = true;
      this.pinchStart = t;
      this.pinchAnchor = f;
    } else if (!pinchNow && this.pinched) {
      this.pinched = false;
      if (this.dragging) {
        this.cb.send({ kind: 'mouse', action: 'up', button: 0 });
        this.dragging = false;
      } else if (t - this.pinchStart < CLICK_MS) {
        this.cb.send({ kind: 'mouse', action: 'down', button: 0 });
        this.cb.send({ kind: 'mouse', action: 'up', button: 0 });
        this.freezeUntil = t + CLICK_FREEZE_MS;
      }
    }
    if (this.pinched && !this.dragging) {
      const moved = Math.hypot(f.x - this.pinchAnchor.x, f.y - this.pinchAnchor.y);
      if (t - this.pinchStart > DRAG_HOLD_MS || moved > DRAG_MOVE_UNITS) {
        this.dragging = true;
        this.cb.send({ kind: 'mouse', action: 'down', button: 0 });
        this.prev = f; // start the drag from where the pinch began
      }
    }

    const middleNow = this.pinchedMiddle
      ? shape.pinchMiddle < PINCH_OFF
      : shape.pinchMiddle < PINCH_ON && shape.middleAway && !this.pinched && shape.pinchIndex > PINCH_OFF;
    if (middleNow && !this.pinchedMiddle) {
      this.pinchedMiddle = true;
      this.cb.send({ kind: 'mouse', action: 'down', button: 2 });
      this.cb.send({ kind: 'mouse', action: 'up', button: 2 });
    } else if (!middleNow && this.pinchedMiddle) {
      this.pinchedMiddle = false;
      this.freezeUntil = t + CLICK_FREEZE_MS;
    }

    // Decide what this frame does.
    let mode: EngineMode;
    if (this.dragging) mode = 'drag';
    else if (this.pinched) mode = 'pinch';
    else if (this.pinchedMiddle) mode = 'rightClick';
    else if (this.pose === 'two') mode = 'scroll';
    else if (this.pose === 'three') mode = 'swipe';
    else if (this.pose === 'fist') mode = 'paused';
    else if (this.pose === 'thumbsUp') mode = 'hold';
    else if (this.pose === 'point') mode = 'precision';
    else mode = 'move';

    // Touchpad: hold the cursor still only when a deliberate pinch is just about to close
    // (must check indexAway/middleAway so curled fingers while pointing never freeze the cursor).
    const closing =
      touch &&
      (this.dragging
        ? shape.pinchIndex > PINCH_ON * 1.4
        : (shape.indexAway && shape.pinchIndex < PINCH_APPROACH) ||
          (shape.middleAway && shape.pinchMiddle < PINCH_APPROACH));

    const canMove =
      (mode === 'move' || mode === 'precision' || mode === 'drag') && t >= this.freezeUntil && !closing;
    this.movePointer(f, t, canMove, mode === 'precision' ? PRECISION : 1, aspect);

    if (mode === 'scroll') this.doScroll(f);
    if (mode === 'swipe') this.doSwipe(f, t);
    if (mode === 'paused' || mode === 'hold') this.doHold(t);

    const pose: EngineStatus['pose'] = this.pinched ? 'pinch' : this.pinchedMiddle ? 'pinchMiddle' : this.pose;
    return { hands: 1, mode, pose };
  }

  private onPoseEnter(pose: Pose, f: { x: number; y: number }, t: number): void {
    if (pose === 'two') {
      this.scrollPrevY = f.y;
      this.scrollPrevX = f.x;
      this.scrollAccum = 0;
      this.scrollAccumX = 0;
    } else if (pose === 'three') {
      this.swipeStart = { x: f.x, t };
      this.swipeFired = false;
    }
    this.holdFired = false;
  }

  private onPoseExit(pose: Pose): void {
    if (pose === 'two') {
      this.scrollPrevY = null;
      this.scrollPrevX = null;
    }
    if (pose === 'three') this.swipeStart = null;
  }

  private movePointer(
    f: { x: number; y: number },
    t: number,
    apply: boolean,
    factor: number,
    aspect: number,
  ): void {
    const { settings } = this;

    if (settings.pointerMode !== 'relative') {
      if (!apply) return;
      // Touchpad: a configurable "touch area" inside the camera frame; absolute: nearly the whole frame.
      const margin = settings.pointerMode === 'touchpad' ? settings.padMargin : 0.18;
      let nx = (f.x / aspect - margin) / (1 - 2 * margin);
      let ny = (f.y - margin) / (1 - 2 * margin);
      nx = Math.min(1, Math.max(0, nx));
      ny = Math.min(1, Math.max(0, ny));
      if (settings.mirror) nx = 1 - nx;
      if (!this.lastAbs || Math.abs(nx - this.lastAbs.x) > 4e-4 || Math.abs(ny - this.lastAbs.y) > 4e-4) {
        this.lastAbs = { x: nx, y: ny };
        this.cb.send({ kind: 'mouse', action: 'move', x: nx, y: ny });
      }
      return;
    }

    const prev = this.prev;
    const dt = Math.max(1, t - this.prevT) / 1000;
    this.prev = f;
    this.prevT = t;
    if (!prev || !apply) {
      this.carry = { x: 0, y: 0 };
      return;
    }

    let dx = f.x - prev.x;
    const dy = f.y - prev.y;
    if (settings.mirror) dx = -dx;
    const dist = Math.hypot(dx, dy);
    if (dist < 6e-4) return; // sub-threshold jitter

    // Pointer acceleration: slow hand = precise, fast hand = travel far.
    const speed = dist / dt; // frame-heights per second
    const accel = Math.min(3, Math.max(0.5, 0.45 + speed * 1.6));
    const gain = BASE_GAIN * settings.sensitivity * accel * factor;

    const px = dx * gain + this.carry.x;
    const py = dy * gain + this.carry.y;
    const mx = Math.round(px);
    const my = Math.round(py);
    this.carry = { x: px - mx, y: py - my };
    if (mx !== 0 || my !== 0) this.cb.send({ kind: 'mouse', action: 'move', dx: mx, dy: my });
  }

  private doScroll(f: { x: number; y: number }): void {
    if (this.scrollPrevY === null || this.scrollPrevX === null) {
      this.scrollPrevY = f.y;
      this.scrollPrevX = f.x;
      return;
    }
    // Hand up → wheel up (matches the touch trackpad's two-finger scroll).
    this.scrollAccum += (this.scrollPrevY - f.y) * this.settings.sensitivity;
    // Hand to the user's right → scroll right.
    const dxCam = f.x - this.scrollPrevX;
    this.scrollAccumX += (this.settings.mirror ? -dxCam : dxCam) * this.settings.sensitivity;
    this.scrollPrevY = f.y;
    this.scrollPrevX = f.x;
    const n = Math.trunc(this.scrollAccum / SCROLL_NOTCH);
    if (n !== 0) {
      this.cb.send({ kind: 'mouse', action: 'scroll', dy: n });
      this.scrollAccum -= n * SCROLL_NOTCH;
    }
    const nx = Math.trunc(this.scrollAccumX / SCROLL_NOTCH);
    if (nx !== 0) {
      this.cb.send({ kind: 'mouse', action: 'scroll', dx: nx });
      this.scrollAccumX -= nx * SCROLL_NOTCH;
    }
  }

  private doSwipe(f: { x: number; y: number }, t: number): void {
    if (!this.swipeStart) this.swipeStart = { x: f.x, t };
    if (this.swipeFired) return;
    let dx = f.x - this.swipeStart.x;
    if (this.settings.mirror) dx = -dx; // user's left/right
    if (Math.abs(dx) > SWIPE_DIST) {
      this.fire(dx > 0 ? 'swipeRight' : 'swipeLeft');
      this.swipeFired = true;
    } else if (t - this.swipeStart.t > SWIPE_WINDOW_MS) {
      this.swipeStart = { x: f.x, t }; // sliding window: only quick flicks count
    }
  }

  private doHold(t: number): void {
    const need = HOLD_MS[this.pose];
    if (need === undefined || this.holdFired) return;
    if (t - this.poseSince >= need) {
      this.holdFired = true;
      this.fire(this.pose === 'thumbsUp' ? 'thumbsUp' : 'fistHold');
    }
  }
}
