import type { HandFrame } from './classify';
import type { ActionId } from './actions';

/**
 * "Learn my gestures": the user records a hand pose a few dozen times, we store
 * the pose as normalised landmark vectors, and at runtime we match live frames
 * against those templates (nearest-neighbour). Everything stays on-device.
 *
 * Pose vector = 20 non-wrist world landmarks (x, y, z), translated so the wrist
 * is the origin and scaled by palm length (wrist → middle-knuckle), so it is
 * independent of distance to the camera and of hand size.
 */

export const LANDMARKS = 21;
export const VECTOR_LEN = LANDMARKS * 3;

export interface CustomGesture {
  id: string;
  name: string;
  action: ActionId;
  enabled: boolean;
  /** Recorded pose vectors (flattened x,y,z per landmark). */
  samples: number[][];
  /** Max match distance (RMS per landmark, in palm lengths). */
  threshold: number;
  /** Hold the pose this long before the action fires. */
  holdMs: number;
}

const STORE_KEY = 'desktop-contr.custom-gestures';
const MAX_SAMPLES = 28;

export function toVector(hand: HandFrame): number[] {
  const w = hand.world;
  const o = w[0];
  const palm = Math.max(1e-4, Math.hypot(w[9].x - o.x, w[9].y - o.y, w[9].z - o.z));
  const v = new Array<number>(VECTOR_LEN);
  for (let i = 0; i < LANDMARKS; i++) {
    v[i * 3] = (w[i].x - o.x) / palm;
    v[i * 3 + 1] = (w[i].y - o.y) / palm;
    v[i * 3 + 2] = (w[i].z - o.z) / palm;
  }
  return v;
}

/** Mirror a pose (so a gesture learned with the right hand also matches the left). */
function flipX(v: number[]): number[] {
  const f = v.slice();
  for (let i = 0; i < LANDMARKS; i++) f[i * 3] = -f[i * 3];
  return f;
}

/** RMS distance per landmark, in palm lengths. */
export function poseDistance(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < VECTOR_LEN; i++) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  return Math.sqrt(sum / LANDMARKS);
}

function centroid(samples: number[][]): number[] {
  const c = new Array<number>(VECTOR_LEN).fill(0);
  for (const s of samples) for (let i = 0; i < VECTOR_LEN; i++) c[i] += s[i];
  for (let i = 0; i < VECTOR_LEN; i++) c[i] /= samples.length;
  return c;
}

/** Evenly thins a sample list down to at most `max` entries. */
function thin(samples: number[][], max: number): number[][] {
  if (samples.length <= max) return samples;
  const out: number[][] = [];
  for (let i = 0; i < max; i++) out.push(samples[Math.floor((i * samples.length) / max)]);
  return out;
}

/** Turns raw recorded poses into a ready-to-store gesture. */
export function buildGesture(name: string, rawSamples: number[][]): CustomGesture {
  const samples = thin(rawSamples, MAX_SAMPLES);
  const c = centroid(samples);
  const dists = samples.map((s) => poseDistance(s, c)).sort((a, b) => a - b);
  const p90 = dists[Math.min(dists.length - 1, Math.floor(dists.length * 0.9))];
  return {
    id: `g${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`,
    name,
    action: 'none',
    enabled: true,
    samples,
    // Generous enough to tolerate natural variation, tight enough to stay distinct.
    threshold: Math.min(0.32, Math.max(0.13, p90 * 1.9 + 0.05)),
    holdMs: 400,
  };
}

/** Closest distance between two gestures' recorded poses (for "too similar" warnings). */
export function gestureSeparation(a: CustomGesture, b: CustomGesture): number {
  let best = Infinity;
  for (const sa of a.samples) {
    for (const sb of b.samples) {
      best = Math.min(best, poseDistance(sa, sb), poseDistance(sa, flipX(sb)));
    }
  }
  return best;
}

export function loadCustomGestures(): CustomGesture[] {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as CustomGesture[];
    return list.filter((g) => Array.isArray(g.samples) && g.samples.every((s) => s.length === VECTOR_LEN));
  } catch {
    return [];
  }
}

export function saveCustomGestures(list: CustomGesture[]): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable */
  }
}

export interface Match {
  gesture: CustomGesture;
  /** distance / threshold — below 1 is a match, lower is better. */
  score: number;
}

export class CustomMatcher {
  private gestures: { g: CustomGesture; flipped: number[][] }[] = [];

  set(list: CustomGesture[]): void {
    this.gestures = list
      .filter((g) => g.enabled && g.samples.length > 0)
      .map((g) => ({ g, flipped: g.samples.map(flipX) }));
  }

  get count(): number {
    return this.gestures.length;
  }

  match(hand: HandFrame): Match | null {
    if (this.gestures.length === 0) return null;
    const v = toVector(hand);
    let best: Match | null = null;
    let second = Infinity;
    for (const { g, flipped } of this.gestures) {
      let d = Infinity;
      for (let i = 0; i < g.samples.length; i++) {
        d = Math.min(d, poseDistance(v, g.samples[i]), poseDistance(v, flipped[i]));
      }
      const score = d / g.threshold;
      if (!best || score < best.score) {
        if (best) second = Math.min(second, best.score);
        best = { gesture: g, score };
      } else {
        second = Math.min(second, score);
      }
    }
    if (!best || best.score >= 1) return null;
    // Ambiguous between two learned gestures → don't guess.
    if (second < 1 && second < best.score * 1.2) return null;
    return best;
  }
}

export type RecorderPhase = 'idle' | 'countdown' | 'capturing';

export interface RecorderEvents {
  onPhase: (phase: RecorderPhase, info: string, progress: number) => void;
  onDone: (samples: number[][]) => void;
  onFail: (reason: string) => void;
}

const COUNTDOWN_MS = 3000;
const CAPTURE_MS = 4000;
const TARGET_SAMPLES = 40;
const MIN_SAMPLES = 15;
const SAMPLE_GAP_MS = 70;

/** Collects pose samples from live frames: a short countdown, then a capture window. */
export class GestureRecorder {
  private phase: RecorderPhase = 'idle';
  private startedAt = 0;
  private captureAt = 0;
  private lastSample = 0;
  private samples: number[][] = [];

  constructor(private ev: RecorderEvents) {}

  get active(): boolean {
    return this.phase !== 'idle';
  }

  start(): void {
    this.phase = 'countdown';
    this.startedAt = 0;
    this.samples = [];
    this.ev.onPhase('countdown', 'Get ready — hold your gesture in view…', 0);
  }

  cancel(): void {
    if (this.phase === 'idle') return;
    this.phase = 'idle';
    this.samples = [];
    this.ev.onPhase('idle', '', 0);
  }

  /** Feed every camera frame (including frames with no hand). */
  feed(hands: HandFrame[], t: number): void {
    if (this.phase === 'idle') return;
    if (!this.startedAt) this.startedAt = t;

    if (this.phase === 'countdown') {
      const left = Math.ceil((COUNTDOWN_MS - (t - this.startedAt)) / 1000);
      if (t - this.startedAt >= COUNTDOWN_MS) {
        this.phase = 'capturing';
        this.captureAt = t;
        this.ev.onPhase('capturing', 'Recording — hold the pose, tilt your hand slightly', 0);
      } else {
        this.ev.onPhase('countdown', `Get ready… ${left}`, 0);
      }
      return;
    }

    // Capturing
    const elapsed = t - this.captureAt;
    if (hands.length === 1 && t - this.lastSample >= SAMPLE_GAP_MS) {
      this.lastSample = t;
      this.samples.push(toVector(hands[0]));
    }
    const progress = Math.min(1, Math.max(this.samples.length / TARGET_SAMPLES, elapsed / CAPTURE_MS));
    this.ev.onPhase('capturing', `Recording… ${this.samples.length} samples`, progress);

    if (this.samples.length >= TARGET_SAMPLES || elapsed >= CAPTURE_MS) {
      const got = this.samples;
      this.phase = 'idle';
      this.samples = [];
      this.ev.onPhase('idle', '', 0);
      if (got.length < MIN_SAMPLES) {
        this.ev.onFail(
          got.length === 0
            ? 'I could not see a hand. Keep exactly one hand clearly in view and try again.'
            : 'Hand was lost too often (only ' + got.length + ' samples). Keep it in view and try again.',
        );
      } else {
        this.ev.onDone(got);
      }
    }
  }
}
