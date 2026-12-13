import type { BodySample, BoundingBox } from '../types';

const GRID_W = 96;
const GRID_H = 72;
const PIXEL_COUNT = GRID_W * GRID_H;
const HIST_BINS = 512; // 8 x 8 x 8 quantized RGB

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * TurboCvTracker — Pure CPU ultra-low-latency body tracker (~1-2ms/frame).
 * Uses foreground/background color likelihood + motion persistence with strict
 * temporal gating so random room flicker/hand movement cannot hallucinate jumps.
 */
export class TurboCvTracker {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;

  private readonly prevRgb = new Uint8Array(PIXEL_COUNT * 3);
  private hasPrevFrame = false;

  private readonly fgHist = new Float32Array(HIST_BINS);
  private readonly bgHist = new Float32Array(HIST_BINS);
  private readonly fgRatio = new Float32Array(HIST_BINS);
  private modelFramesLearned = 0;
  private learningModel = true;

  private readonly colMass = new Float32Array(GRID_W);
  private readonly rowMass = new Float32Array(GRID_H);

  private lastCenterX = 0.5;
  private lastTopY = 0.24;
  private lastCenterY = 0.48;
  private lastSpan = 0.38;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = GRID_W;
    this.canvas.height = GRID_H;
    const ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Could not create 2D context for TurboCvTracker');
    }
    this.ctx = ctx;
  }

  beginModelCalibration(): void {
    this.fgHist.fill(0.5);
    this.bgHist.fill(0.5);
    this.fgRatio.fill(0.35);
    this.modelFramesLearned = 0;
    this.learningModel = true;
    this.lastCenterX = 0.5;
    this.lastTopY = 0.24;
    this.lastCenterY = 0.48;
  }

  reset(): void {
    this.hasPrevFrame = false;
    this.beginModelCalibration();
  }

  processFrame(video: HTMLVideoElement, timestampMs: number): BodySample {
    const t0 = performance.now();

    if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
      return {
        timestampMs,
        detected: false,
        confidence: 0,
        centerX: this.lastCenterX,
        topY: this.lastTopY,
        centerY: this.lastCenterY,
        bodySpan: this.lastSpan,
        verticalFlux: 0,
        horizontalFlux: 0,
        processMs: performance.now() - t0,
      };
    }

    this.ctx.save();
    this.ctx.setTransform(-1, 0, 0, 1, GRID_W, 0);
    this.ctx.drawImage(video, 0, 0, GRID_W, GRID_H);
    this.ctx.restore();

    const frameData = this.ctx.getImageData(0, 0, GRID_W, GRID_H).data;

    if (this.learningModel) {
      this.updateColorModel(frameData);
    }

    this.colMass.fill(0);
    this.rowMass.fill(0);

    let totalMass = 0;
    const focusX = this.lastCenterX * GRID_W;
    const focusRadius = GRID_W * 0.4;

    for (let y = 0; y < GRID_H; y++) {
      const rowOffset = y * GRID_W;
      const yWeight = y < 3 ? 0.25 : 1.0;

      for (let x = 0; x < GRID_W; x++) {
        const idx = rowOffset + x;
        const p4 = idx * 4;
        const p3 = idx * 3;

        const r = frameData[p4];
        const g = frameData[p4 + 1];
        const b = frameData[p4 + 2];

        let motion = 0;
        if (this.hasPrevFrame) {
          const diff =
            Math.abs(r - this.prevRgb[p3]) +
            Math.abs(g - this.prevRgb[p3 + 1]) +
            Math.abs(b - this.prevRgb[p3 + 2]);
          if (diff > 48) {
            motion = Math.min(1, (diff - 48) / 140);
          }
        }
        this.prevRgb[p3] = r;
        this.prevRgb[p3 + 1] = g;
        this.prevRgb[p3 + 2] = b;

        const bin = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
        const fgProb = this.fgRatio[bin];

        const dxFocus = Math.abs(x - focusX);
        const spatial =
          dxFocus < focusRadius
            ? 1.0
            : Math.max(0.22, 1.0 - (dxFocus - focusRadius) / (GRID_W * 0.5));

        // Stricter foreground threshold (> 0.62) reduces room-wall noise dramatically
        const fgClean = fgProb > 0.62 ? (fgProb - 0.62) * 2.6 : 0;
        const w = (fgClean * 0.9 + motion * 1.1) * spatial * yWeight;

        if (w > 0.08) {
          this.colMass[x] += w;
          this.rowMass[y] += w;
          totalMass += w;
        }
      }
    }

    this.hasPrevFrame = true;

    if (totalMass < 28) {
      return {
        timestampMs,
        detected: false,
        confidence: 0,
        centerX: this.lastCenterX,
        topY: this.lastTopY,
        centerY: this.lastCenterY,
        bodySpan: this.lastSpan,
        verticalFlux: 0,
        horizontalFlux: 0,
        processMs: performance.now() - t0,
      };
    }

    let xWeightedSum = 0;
    let xCum = 0;
    let xLow = 0;
    let xHigh = GRID_W - 1;
    let foundXLow = false;
    let foundXHigh = false;
    const xLowTarget = totalMass * 0.16;
    const xHighTarget = totalMass * 0.84;

    for (let x = 0; x < GRID_W; x++) {
      const m = this.colMass[x];
      xWeightedSum += x * m;
      xCum += m;
      if (!foundXLow && xCum >= xLowTarget) {
        xLow = x;
        foundXLow = true;
      }
      if (!foundXHigh && xCum >= xHighTarget) {
        xHigh = x;
        foundXHigh = true;
      }
    }

    let yWeightedSum = 0;
    let yCum = 0;
    let yTop = 0;
    let yBottom = GRID_H - 1;
    let foundYTop = false;
    let foundYBottom = false;
    const yTopTarget = totalMass * 0.12;
    const yBottomTarget = totalMass * 0.85;

    for (let y = 0; y < GRID_H; y++) {
      const m = this.rowMass[y];
      yWeightedSum += y * m;
      yCum += m;
      if (!foundYTop && yCum >= yTopTarget) {
        yTop = y;
        foundYTop = true;
      }
      if (!foundYBottom && yCum >= yBottomTarget) {
        yBottom = y;
        foundYBottom = true;
      }
    }

    const centerX = clamp(xWeightedSum / totalMass / GRID_W, 0.02, 0.98);
    const topY = clamp(yTop / GRID_H, 0.04, 0.92);
    const centerY = clamp(yWeightedSum / totalMass / GRID_H, 0.08, 0.95);
    const bodySpan = clamp((yBottom - yTop) / GRID_H, 0.2, 0.65);

    this.lastCenterX = centerX;
    this.lastTopY = topY;
    this.lastCenterY = centerY;
    this.lastSpan = bodySpan;

    const bbox: BoundingBox = {
      x: xLow / GRID_W,
      y: yTop / GRID_H,
      w: Math.max(0.08, (xHigh - xLow) / GRID_W),
      h: Math.max(0.16, (yBottom - yTop) / GRID_H),
    };

    const confidence = clamp(totalMass / 190, 0.25, 1.0);

    return {
      timestampMs,
      detected: true,
      confidence,
      centerX,
      topY,
      centerY,
      bodySpan,
      // Intentionally 0: motion-centroid teleportation caused false jump triggers on real cameras
      verticalFlux: 0,
      horizontalFlux: 0,
      bbox,
      processMs: performance.now() - t0,
    };
  }

  private updateColorModel(frameData: Uint8ClampedArray): void {
    const fgX0 = Math.floor(GRID_W * 0.34);
    const fgX1 = Math.floor(GRID_W * 0.66);
    const fgY0 = Math.floor(GRID_H * 0.2);
    const fgY1 = Math.floor(GRID_H * 0.84);

    const bgLeftMax = Math.floor(GRID_W * 0.16);
    const bgRightMin = Math.floor(GRID_W * 0.84);

    for (let y = 0; y < GRID_H; y++) {
      const rowOffset = y * GRID_W;
      for (let x = 0; x < GRID_W; x++) {
        const p4 = (rowOffset + x) * 4;
        const bin =
          ((frameData[p4] >> 5) << 6) |
          ((frameData[p4 + 1] >> 5) << 3) |
          (frameData[p4 + 2] >> 5);

        if (x >= fgX0 && x <= fgX1 && y >= fgY0 && y <= fgY1) {
          this.fgHist[bin] += 1;
        } else if (x <= bgLeftMax || x >= bgRightMin) {
          this.bgHist[bin] += 1.5;
        }
      }
    }

    this.modelFramesLearned++;

    let fgTotal = 0;
    let bgTotal = 0;
    for (let i = 0; i < HIST_BINS; i++) {
      fgTotal += this.fgHist[i];
      bgTotal += this.bgHist[i];
    }
    const invFg = 1 / Math.max(1, fgTotal);
    const invBg = 1 / Math.max(1, bgTotal);

    for (let i = 0; i < HIST_BINS; i++) {
      const pFg = this.fgHist[i] * invFg;
      const pBg = this.bgHist[i] * invBg;
      this.fgRatio[i] = pFg / (pFg + pBg + 1e-6);
    }

    if (this.modelFramesLearned >= 18) {
      this.learningModel = false;
    }
  }
}
