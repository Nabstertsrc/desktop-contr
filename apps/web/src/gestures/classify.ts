/**
 * Per-frame hand pose classification from MediaPipe hand landmarks.
 *
 * Landmark indices: 0 wrist · thumb 1-4 · index 5-8 · middle 9-12 ·
 * ring 13-16 · pinky 17-20 (each finger: MCP, PIP, DIP, TIP).
 *
 * World landmarks (metres, rotation-independent) are used for finger
 * shape; image landmarks (normalised to the frame) are used for position.
 */

export interface Pt {
  x: number;
  y: number;
  z: number;
}

export interface HandFrame {
  /** Normalised image landmarks (x, y in 0..1 of the frame). */
  image: Pt[];
  /** World landmarks in metres. */
  world: Pt[];
}

export type Pose = 'open' | 'point' | 'two' | 'three' | 'fist' | 'thumbsUp' | 'other';

export interface HandShape {
  pose: Pose;
  /** thumb-tip ↔ index-tip distance, in palm lengths. */
  pinchIndex: number;
  /** thumb-tip ↔ middle-tip distance, in palm lengths. */
  pinchMiddle: number;
  /** Index / middle tip far enough from the wrist that a pinch is deliberate (not a fist). */
  indexAway: boolean;
  middleAway: boolean;
}

const d3 = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Ratio of MCP→TIP distance to the joint chain length: ~1 straight, ~0.4 curled. */
function straightness(w: Pt[], mcp: number): number {
  const chain = d3(w[mcp], w[mcp + 1]) + d3(w[mcp + 1], w[mcp + 2]) + d3(w[mcp + 2], w[mcp + 3]);
  return chain > 0 ? d3(w[mcp], w[mcp + 3]) / chain : 0;
}

function extended(w: Pt[], mcp: number): boolean {
  const tipFar = d3(w[0], w[mcp + 3]) > d3(w[0], w[mcp + 1]) * 1.05;
  return tipFar && straightness(w, mcp) > 0.86;
}

/** Isotropic image-space distance (corrects for non-square frames). */
export function imgDist(a: Pt, b: Pt, aspect: number): number {
  return Math.hypot((a.x - b.x) * aspect, a.y - b.y);
}

/** Stable palm-centre anchor in isotropic image units (x scaled by aspect). */
export function palmAnchor(img: Pt[], aspect: number): { x: number; y: number } {
  const ids = [0, 5, 9, 13, 17];
  let x = 0;
  let y = 0;
  for (const i of ids) {
    x += img[i].x;
    y += img[i].y;
  }
  return { x: (x / ids.length) * aspect, y: y / ids.length };
}

export function palmSizeImg(img: Pt[], aspect: number): number {
  return imgDist(img[0], img[9], aspect);
}

export function classifyHand(hand: HandFrame, aspect: number): HandShape {
  const w = hand.world;
  const img = hand.image;
  const palm = Math.max(1e-4, d3(w[0], w[9]));

  const idx = extended(w, 5);
  const mid = extended(w, 9);
  const ring = extended(w, 13);
  const pinky = extended(w, 17);

  const thumbOut = d3(w[4], w[9]) / palm > 0.7 && d3(w[4], w[1]) > d3(w[3], w[1]);

  let pose: Pose = 'other';
  if (!idx && !mid && !ring && !pinky) {
    const palmImg = palmSizeImg(img, aspect);
    const thumbUp =
      thumbOut &&
      img[4].y < img[3].y &&
      img[3].y < img[2].y &&
      img[2].y - img[4].y > 0.45 * palmImg &&
      img[4].y < Math.min(img[5].y, img[9].y, img[13].y, img[17].y);
    pose = thumbUp ? 'thumbsUp' : 'fist';
  } else if (idx && mid && ring && pinky) {
    pose = 'open';
  } else if (idx && !mid && !ring && !pinky) {
    pose = 'point';
  } else if (idx && mid && !ring && !pinky) {
    pose = 'two';
  } else if (idx && mid && ring && !pinky) {
    pose = 'three';
  }

  return {
    pose,
    pinchIndex: d3(w[4], w[8]) / palm,
    pinchMiddle: d3(w[4], w[12]) / palm,
    indexAway: d3(w[0], w[8]) / palm > 0.95,
    middleAway: d3(w[0], w[12]) / palm > 0.95,
  };
}
