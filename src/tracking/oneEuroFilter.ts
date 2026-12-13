/**
 * One-Euro Filter for ultra-low-latency signal smoothing.
 * Keeps jitter near zero when standing still while preserving near-zero phase lag
 * during rapid cardio movements (jumps, squats, side-steps).
 * Reference: Casiez, Roussel, Vogel (CHI 2012).
 */
export class OneEuroFilter {
  private readonly minCutoff: number;
  private readonly beta: number;
  private readonly dCutoff: number;

  private xPrev: number | null = null;
  private dxPrev = 0;
  private tPrevMs: number | null = null;

  constructor(minCutoff = 1.8, beta = 0.08, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  reset(): void {
    this.xPrev = null;
    this.dxPrev = 0;
    this.tPrevMs = null;
  }

  filter(value: number, timestampMs: number): number {
    if (this.xPrev === null || this.tPrevMs === null) {
      this.xPrev = value;
      this.dxPrev = 0;
      this.tPrevMs = timestampMs;
      return value;
    }

    const dtSec = Math.max(0.001, (timestampMs - this.tPrevMs) / 1000);
    const rate = 1 / dtSec;

    const dx = (value - this.xPrev) * rate;
    const aD = this.alpha(this.dCutoff, dtSec);
    const edx = aD * dx + (1 - aD) * this.dxPrev;

    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    const aX = this.alpha(cutoff, dtSec);
    const xHat = aX * value + (1 - aX) * this.xPrev;

    this.xPrev = xHat;
    this.dxPrev = edx;
    this.tPrevMs = timestampMs;
    return xHat;
  }

  get velocity(): number {
    return this.dxPrev;
  }

  private alpha(cutoff: number, dtSec: number): number {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dtSec);
  }
}
