import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { BodySample, LandmarkPoint } from '../types';

const WASM_BASE_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm';
const POSE_LITE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * PoseLiteTracker — GPU-accelerated MediaPipe BlazePose Lite (~4-10ms on WebGL GPU).
 * Immune to busy rooms, changing lighting, shadows, and clothing colors.
 */
export class PoseLiteTracker {
  private landmarker: PoseLandmarker | null = null;
  private initPromise: Promise<void> | null = null;
  private lastVideoTime = -1;
  private lastTimestampMs = 0;
  private lastSample: BodySample | null = null;

  get isReady(): boolean {
    return this.landmarker !== null;
  }

  async init(): Promise<void> {
    if (this.landmarker) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const vision = await FilesetResolver.forVisionTasks(WASM_BASE_URL);
      try {
        this.landmarker = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: POSE_LITE_MODEL_URL,
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: 0.45,
          minPosePresenceConfidence: 0.45,
          minTrackingConfidence: 0.45,
        });
      } catch {
        // Fallback to CPU delegate if WebGL GPU delegate isn't available
        this.landmarker = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: POSE_LITE_MODEL_URL,
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: 0.45,
          minPosePresenceConfidence: 0.45,
          minTrackingConfidence: 0.45,
        });
      }
    })();

    try {
      await this.initPromise;
    } catch (err) {
      this.initPromise = null;
      throw err;
    }
  }

  processFrame(video: HTMLVideoElement, timestampMs: number): BodySample {
    const t0 = performance.now();

    if (
      !this.landmarker ||
      video.readyState < 2 ||
      video.videoWidth === 0 ||
      video.videoHeight === 0
    ) {
      return this.emptySample(timestampMs, performance.now() - t0);
    }

    // Avoid duplicate inference on the exact same decoded video frame
    if (video.currentTime === this.lastVideoTime && this.lastSample) {
      return {
        ...this.lastSample,
        timestampMs,
        processMs: performance.now() - t0,
      };
    }

    // MediaPipe requires strictly monotonically increasing timestamps
    const safeTs = Math.max(this.lastTimestampMs + 1, Math.round(timestampMs));
    this.lastVideoTime = video.currentTime;
    this.lastTimestampMs = safeTs;

    const result = this.landmarker.detectForVideo(video, safeTs);
    const pose = result.landmarks?.[0];
    const processMs = performance.now() - t0;

    if (!pose || pose.length < 25) {
      return this.emptySample(timestampMs, processMs);
    }

    const nose = pose[0];
    const lShoulder = pose[11];
    const rShoulder = pose[12];
    const lElbow = pose[13];
    const rElbow = pose[14];
    const lWrist = pose[15];
    const rWrist = pose[16];
    const lHip = pose[23];
    const rHip = pose[24];

    const shoulderVis =
      ((lShoulder.visibility ?? 0.7) + (rShoulder.visibility ?? 0.7)) * 0.5;
    if (shoulderVis < 0.25) {
      return this.emptySample(timestampMs, processMs);
    }

    // Mirror X (1 - x) so 0 = player's left, 1 = player's right (matches mirrored preview)
    const shoulderX = 1 - (lShoulder.x + rShoulder.x) * 0.5;
    const shoulderY = (lShoulder.y + rShoulder.y) * 0.5;
    const noseX = 1 - nose.x;
    const noseY = nose.y;

    const hipsVisible =
      (lHip.visibility ?? 0.5) > 0.4 &&
      (rHip.visibility ?? 0.5) > 0.4 &&
      lHip.y < 1.05 &&
      rHip.y < 1.05;
    const hipX = 1 - (lHip.x + rHip.x) * 0.5;
    const hipY = (lHip.y + rHip.y) * 0.5;

    // Horizontal torso anchor: shoulders + hips (immune to arm waving!)
    const centerX = hipsVisible
      ? clamp(shoulderX * 0.6 + hipX * 0.4, 0.02, 0.98)
      : clamp(shoulderX * 0.8 + noseX * 0.2, 0.02, 0.98);

    // Vertical anchor: primarily shoulders (stable against head nods!) blended with nose
    const topY = clamp(shoulderY * 0.65 + noseY * 0.35, 0.02, 0.96);
    const centerY = hipsVisible
      ? clamp(shoulderY * 0.65 + hipY * 0.35, 0.08, 0.96)
      : clamp(shoulderY, 0.08, 0.96);

    // Body scale anchored to torso height (prevents wide close-up shoulders from inflating
    // jump/duck thresholds too far downward!)
    const shoulderWidth = Math.hypot(
      lShoulder.x - rShoulder.x,
      lShoulder.y - rShoulder.y
    );
    const torsoHeight = hipsVisible
      ? Math.max(0.08, Math.abs(hipY - shoulderY))
      : shoulderWidth * 1.25;
    const bodySpan = clamp(
      hipsVisible
        ? torsoHeight * 0.92 + shoulderWidth * 0.24
        : shoulderWidth * 1.25,
      0.15,
      0.46
    );

    const confidence = clamp(
      ((lShoulder.visibility ?? 0.8) +
        (rShoulder.visibility ?? 0.8) +
        (nose.visibility ?? 0.8)) /
        3,
      0.25,
      1.0
    );

    const landmarks: LandmarkPoint[] = [
      { x: 1 - nose.x, y: nose.y, name: 'nose' },
      { x: 1 - lShoulder.x, y: lShoulder.y, name: 'lShoulder' },
      { x: 1 - rShoulder.x, y: rShoulder.y, name: 'rShoulder' },
      { x: 1 - lElbow.x, y: lElbow.y, name: 'lElbow' },
      { x: 1 - rElbow.x, y: rElbow.y, name: 'rElbow' },
      { x: 1 - lWrist.x, y: lWrist.y, name: 'lWrist' },
      { x: 1 - rWrist.x, y: rWrist.y, name: 'rWrist' },
      { x: 1 - lHip.x, y: lHip.y, name: 'lHip' },
      { x: 1 - rHip.x, y: rHip.y, name: 'rHip' },
    ];

    const sample: BodySample = {
      timestampMs,
      detected: true,
      confidence,
      centerX,
      topY,
      centerY,
      bodySpan,
      verticalFlux: 0,
      horizontalFlux: 0,
      landmarks,
      processMs,
    };

    this.lastSample = sample;
    return sample;
  }

  private emptySample(timestampMs: number, processMs: number): BodySample {
    return {
      timestampMs,
      detected: false,
      confidence: 0,
      centerX: this.lastSample?.centerX ?? 0.5,
      topY: this.lastSample?.topY ?? 0.3,
      centerY: this.lastSample?.centerY ?? 0.45,
      bodySpan: this.lastSample?.bodySpan ?? 0.32,
      verticalFlux: 0,
      horizontalFlux: 0,
      processMs,
    };
  }

  dispose(): void {
    this.landmarker?.close();
    this.landmarker = null;
    this.initPromise = null;
    this.lastSample = null;
  }
}
