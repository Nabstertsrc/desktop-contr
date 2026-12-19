import { FilesetResolver, HandLandmarker, type HandLandmarkerResult } from '@mediapipe/tasks-vision';

/**
 * Camera + MediaPipe HandLandmarker loop. Everything runs on-device in the
 * browser/WebView (WASM + WebGL) — no cloud API, no per-use cost, works
 * offline once the model files are cached/bundled.
 */

const asset = (p: string) => new URL(p, document.baseURI).href;

let landmarkerPromise: Promise<HandLandmarker> | null = null;

async function createLandmarker(): Promise<HandLandmarker> {
  const fileset = await FilesetResolver.forVisionTasks(asset('mediapipe/wasm'));
  const options = (delegate: 'GPU' | 'CPU') => ({
    baseOptions: { modelAssetPath: asset('mediapipe/hand_landmarker.task'), delegate },
    runningMode: 'VIDEO' as const,
    numHands: 2,
    minHandDetectionConfidence: 0.6,
    minHandPresenceConfidence: 0.6,
    minTrackingConfidence: 0.5,
  });
  try {
    return await HandLandmarker.createFromOptions(fileset, options('GPU'));
  } catch {
    return await HandLandmarker.createFromOptions(fileset, options('CPU'));
  }
}

/** Loads (once) and returns the shared hand landmarker. */
export function getLandmarker(): Promise<HandLandmarker> {
  if (!landmarkerPromise) {
    landmarkerPromise = createLandmarker().catch((e) => {
      landmarkerPromise = null;
      throw e;
    });
  }
  return landmarkerPromise;
}

export const HAND_CONNECTIONS = HandLandmarker.HAND_CONNECTIONS;

export type FrameCallback = (result: HandLandmarkerResult, aspect: number, t: number) => void;

type VideoWithRvfc = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: () => void) => number;
  cancelVideoFrameCallback?: (id: number) => void;
};

export class HandTracker {
  private stream: MediaStream | null = null;
  private running = false;
  private rafId: number | null = null;
  private rvfcId: number | null = null;
  private lastVideoTime = -1;
  private lastTs = 0;
  fps = 0;

  constructor(
    private video: VideoWithRvfc,
    private onFrame: FrameCallback,
    private onEnded?: () => void,
  ) { }

  async start(facing: 'user' | 'environment', deviceId?: string): Promise<void> {
    this.stop();
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera API unavailable (the page must be served over HTTPS).');
    }
    // MediaPipe internally resizes to ~224x224; capturing at 320x240 cuts GPU/CPU upload
    // latency by 4× and allows 60 fps webcams to run at full frame rate.
    const videoConstraints: MediaTrackConstraints = {
      width: { ideal: 320, max: 640 },
      height: { ideal: 240, max: 480 },
      frameRate: { ideal: 60 },
    };
    if (deviceId) videoConstraints.deviceId = { exact: deviceId };
    else videoConstraints.facingMode = facing;

    const [landmarker, stream] = await Promise.all([
      getLandmarker(),
      navigator.mediaDevices.getUserMedia({
        audio: false,
        video: videoConstraints,
      }),
    ]);
    this.stream = stream;
    stream.getVideoTracks()[0]?.addEventListener('ended', () => this.onEnded?.());
    this.video.srcObject = stream;
    this.video.muted = true;
    this.video.playsInline = true;
    await this.video.play();
    this.running = true;

    const step = () => {
      if (!this.running) return;
      const v = this.video;
      if (v.readyState >= 2 && v.currentTime !== this.lastVideoTime && v.videoWidth > 0) {
        this.lastVideoTime = v.currentTime;
        // detectForVideo needs strictly increasing timestamps.
        const now = Math.max(performance.now(), this.lastTs + 1);
        const dt = now - this.lastTs;
        this.lastTs = now;
        if (dt > 0 && dt < 1000) this.fps = this.fps * 0.9 + (1000 / dt) * 0.1;
        try {
          const result = landmarker.detectForVideo(v, now);
          this.onFrame(result, v.videoWidth / v.videoHeight, now);
        } catch (e) {
          console.warn('[hands] detect failed', e);
        }
      }
      schedule();
    };
    const schedule = () => {
      if (!this.running) return;
      if (this.video.requestVideoFrameCallback) {
        this.rvfcId = this.video.requestVideoFrameCallback(step);
      } else {
        this.rafId = requestAnimationFrame(step);
      }
    };
    schedule();
  }

  stop(): void {
    this.running = false;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    if (this.rvfcId !== null) this.video.cancelVideoFrameCallback?.(this.rvfcId);
    this.rafId = null;
    this.rvfcId = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.lastVideoTime = -1;
  }
}
