/**
 * One Euro Filter (Casiez et al. 2012): an adaptive low-pass filter that
 * removes jitter when the hand is still while staying responsive when it moves
 * fast. Ideal for camera-based pointing where landmark noise is high.
 */
class LowPass {
  private y: number | null = null;

  filter(x: number, alpha: number): number {
    this.y = this.y === null ? x : alpha * x + (1 - alpha) * this.y;
    return this.y;
  }

  last(): number | null {
    return this.y;
  }

  reset(): void {
    this.y = null;
  }
}

function alphaFor(cutoffHz: number, dtSec: number): number {
  const tau = 1 / (2 * Math.PI * cutoffHz);
  return 1 / (1 + tau / dtSec);
}

export class OneEuroFilter {
  private xFilt = new LowPass();
  private dxFilt = new LowPass();
  private lastT: number | null = null;

  constructor(
    public minCutoff = 1.2,
    public beta = 8,
    public dCutoff = 1.0,
  ) {}

  /** @param x raw value  @param tMs timestamp in milliseconds */
  filter(x: number, tMs: number): number {
    const prevT = this.lastT;
    this.lastT = tMs;
    if (prevT === null) {
      this.dxFilt.filter(0, 1);
      return this.xFilt.filter(x, 1);
    }
    const dt = Math.max(1e-3, (tMs - prevT) / 1000);
    const prevX = this.xFilt.last() ?? x;
    const dx = (x - prevX) / dt;
    const edx = this.dxFilt.filter(dx, alphaFor(this.dCutoff, dt));
    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    return this.xFilt.filter(x, alphaFor(cutoff, dt));
  }

  reset(): void {
    this.xFilt.reset();
    this.dxFilt.reset();
    this.lastT = null;
  }
}
