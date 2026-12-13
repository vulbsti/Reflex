import type {
  BodySample,
  CalibrationProfile,
  Lane,
  LiveMotionIntent,
  PlayerActionEvent,
} from '../types';
import { OneEuroFilter } from './oneEuroFilter';

export interface GestureConfig {
  sensitivity: number; // 0.6 (less sensitive) .. 1.6 (more sensitive), default 1.0
}

export type CalibrationPhase =
  | 'idle'
  | 'waiting-body'
  | 'moving'
  | 'holding-still'
  | 'done';

export interface GestureDebugState {
  lane: Lane;
  isDucking: boolean;
  filteredX: number;
  filteredTopY: number;
  filteredCenterY: number;
  vx: number;
  vy: number;
  upDisp: number;
  dxNorm: number;
  leftBoundaryX: number;
  rightBoundaryX: number;
  jumpLineY: number;
  duckLineY: number;
}

const DEFAULT_PROFILE: CalibrationProfile = {
  neutralX: 0.5,
  neutralTopY: 0.27,
  neutralCenterY: 0.46,
  bodySpan: 0.45,
  calibratedAtMs: 0,
};

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) * 0.5
    : sorted[mid];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export class GestureEngine {
  private profile: CalibrationProfile = { ...DEFAULT_PROFILE };
  private sensitivity = 1.0;

  // One-Euro filters tuned for normalized 0..1 coordinates at 30-60 FPS
  private readonly xFilter = new OneEuroFilter(4.5, 7.0, 4.0);
  private readonly topYFilter = new OneEuroFilter(4.8, 8.0, 4.0);
  private readonly centerYFilter = new OneEuroFilter(4.8, 8.0, 4.0);

  private currentLane: Lane = 0;
  private isDucking = false;

  // Jump re-arm latch: prevents double-jumping while airborne or descending!
  private jumpArmed = true;
  private lastJumpAtMs = -10000;
  private lastDuckStartAtMs = -10000;
  private lastDuckEndAtMs = -10000;
  private lastLaneChangeAtMs = -10000;
  private lastLaneChangeDir: -1 | 0 | 1 = 0;
  private lastLateralBurstAtMs = -10000;
  private lastDetectedAtMs = -10000;

  // Biomechanics streaks & persistence timers
  private upwardStreak = 0;
  private lateralLeftStreak = 0;
  private lateralRightStreak = 0;
  private duckCandidateSinceMs: number | null = null;

  private prevTimestampMs: number | null = null;
  private prevRawTopY: number | null = null;
  private prevRawCenterY: number | null = null;
  private prevRawX: number | null = null;

  private filteredX = 0.5;
  private filteredTopY = 0.27;
  private filteredCenterY = 0.46;
  private vx = 0;
  private vy = 0;
  private lastUpDisp = 0;
  private lastDxNorm = 0;

  // Stillness-gated sliding-window calibration (lets player step back from laptop before locking!)
  private calibrating = false;
  private calibPhase: CalibrationPhase = 'idle';
  private calibDurationMs = 750;
  private calibMinSamples = 10;
  private calibSamples: BodySample[] = [];
  private isCalibrated = false;

  constructor(config?: Partial<GestureConfig>) {
    if (config?.sensitivity !== undefined) {
      this.sensitivity = clamp(config.sensitivity, 0.6, 1.6);
    }
  }

  setSensitivity(value: number): void {
    this.sensitivity = clamp(value, 0.6, 1.6);
  }

  getSensitivity(): number {
    return this.sensitivity;
  }

  getProfile(): CalibrationProfile {
    return { ...this.profile };
  }

  get calibrated(): boolean {
    return this.isCalibrated;
  }

  get isCalibrating(): boolean {
    return this.calibrating;
  }

  get calibrationPhase(): CalibrationPhase {
    return this.calibPhase;
  }

  get lane(): Lane {
    return this.currentLane;
  }

  get ducking(): boolean {
    return this.isDucking;
  }

  resetMotionState(): void {
    this.xFilter.reset();
    this.topYFilter.reset();
    this.centerYFilter.reset();
    this.currentLane = 0;
    this.isDucking = false;
    this.jumpArmed = true;
    this.upwardStreak = 0;
    this.lateralLeftStreak = 0;
    this.lateralRightStreak = 0;
    this.lastLaneChangeDir = 0;
    this.duckCandidateSinceMs = null;
    this.prevTimestampMs = null;
    this.prevRawTopY = null;
    this.prevRawCenterY = null;
    this.prevRawX = null;
    this.vx = 0;
    this.vy = 0;
    this.lastUpDisp = 0;
    this.lastDxNorm = 0;
  }

  beginCalibration(_nowMs: number, durationMs = 750): void {
    this.calibrating = true;
    this.calibPhase = 'waiting-body';
    this.calibDurationMs = durationMs;
    this.calibSamples = [];
    this.resetMotionState();
  }

  cancelCalibration(): void {
    this.calibrating = false;
    this.calibPhase = 'idle';
    this.calibSamples = [];
  }

  getCalibrationProgress(nowMs: number): number {
    if (!this.calibrating) return this.isCalibrated ? 1 : 0;
    if (this.calibSamples.length < 2) {
      return 0;
    }
    const windowSpanMs = Math.max(
      0,
      nowMs - this.calibSamples[0].timestampMs
    );
    const timeProgress = clamp(windowSpanMs / this.calibDurationMs, 0, 1);
    const sampleProgress = clamp(
      this.calibSamples.length / this.calibMinSamples,
      0,
      1
    );
    return Math.min(timeProgress, sampleProgress);
  }

  setProfile(profile: CalibrationProfile): void {
    this.profile = { ...profile };
    this.isCalibrated = true;
    this.calibrating = false;
    this.calibPhase = 'done';
    this.resetMotionState();
  }

  private getLaneThresholds(): {
    enterFrameX: number;
    exitFrameX: number;
    snapMinFrameX: number;
  } {
    const scale = clamp(this.profile.bodySpan, 0.15, 0.48);
    const invSens = 1 / this.sensitivity;
    // Calibrated from real full-body footage: ~12.5%-15% frame offset for crisp 3-lane stepping/hopping
    const enterFrameX = clamp(Math.max(0.11, scale * 0.31) * invSens, 0.085, 0.19);
    const exitFrameX = enterFrameX * 0.62;
    const snapMinFrameX = enterFrameX * 0.34;
    return { enterFrameX, exitFrameX, snapMinFrameX };
  }

  /**
   * Processes one BodySample and returns any triggered actions.
   */
  process(sample: BodySample): {
    actions: PlayerActionEvent[];
    calibrationDone: boolean;
    calibrationProgress: number;
    calibrationPhase: CalibrationPhase;
  } {
    const actions: PlayerActionEvent[] = [];
    const now = sample.timestampMs;

    if (!sample.detected || sample.confidence < 0.2) {
      if (this.calibrating) {
        this.calibPhase = 'waiting-body';
        this.calibSamples = [];
      }
      return {
        actions,
        calibrationDone: false,
        calibrationProgress: this.getCalibrationProgress(now),
        calibrationPhase: this.calibPhase,
      };
    }

    // -----------------------------------------------------------------------
    // STILLNESS-GATED SLIDING-WINDOW CALIBRATION
    // Waits while the player walks back from their laptop, then locks cleanly
    // once their standing window stays steady for calibDurationMs (~0.75s).
    // -----------------------------------------------------------------------
    if (this.calibrating) {
      const inStandingZone =
        sample.centerX > 0.2 &&
        sample.centerX < 0.8 &&
        sample.topY > 0.08 &&
        sample.topY < 0.72;

      if (!inStandingZone) {
        this.calibPhase = 'moving';
        this.calibSamples = [];
        return {
          actions,
          calibrationDone: false,
          calibrationProgress: 0,
          calibrationPhase: this.calibPhase,
        };
      }

      this.calibSamples.push(sample);
      // Trim samples older than calibDurationMs + 150ms
      const cutoffMs = now - (this.calibDurationMs + 150);
      while (
        this.calibSamples.length > 0 &&
        this.calibSamples[0].timestampMs < cutoffMs
      ) {
        this.calibSamples.shift();
      }

      // Check stability over the collected window (immune to 1-frame 30fps derivative jitter!)
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const s of this.calibSamples) {
        if (s.centerX < minX) minX = s.centerX;
        if (s.centerX > maxX) maxX = s.centerX;
        if (s.topY < minY) minY = s.topY;
        if (s.topY > maxY) maxY = s.topY;
      }

      const rangeX = maxX - minX;
      const rangeY = maxY - minY;
      if (rangeX > 0.095 || rangeY > 0.075) {
        // Player is still walking back into spot — slide window forward instead of hard-resetting
        while (this.calibSamples.length > 3) {
          this.calibSamples.shift();
        }
        this.calibPhase = 'moving';
        return {
          actions,
          calibrationDone: false,
          calibrationProgress: 0,
          calibrationPhase: this.calibPhase,
        };
      }

      this.calibPhase = 'holding-still';
      const progress = this.getCalibrationProgress(now);
      if (progress >= 1 && this.calibSamples.length >= this.calibMinSamples) {
        const neutralX = median(this.calibSamples.map((s) => s.centerX));
        const neutralTopY = median(this.calibSamples.map((s) => s.topY));
        const neutralCenterY = median(this.calibSamples.map((s) => s.centerY));
        const rawSpan = median(this.calibSamples.map((s) => s.bodySpan));
        this.profile = {
          neutralX: clamp(neutralX, 0.22, 0.78),
          neutralTopY: clamp(neutralTopY, 0.08, 0.7),
          neutralCenterY: clamp(neutralCenterY, 0.16, 0.84),
          bodySpan: clamp(rawSpan, 0.14, 0.62),
          calibratedAtMs: now,
        };
        this.isCalibrated = true;
        this.calibrating = false;
        this.calibPhase = 'done';
        this.calibSamples = [];
        this.resetMotionState();
        this.filteredX = this.profile.neutralX;
        this.filteredTopY = this.profile.neutralTopY;
        this.filteredCenterY = this.profile.neutralCenterY;
        return {
          actions,
          calibrationDone: true,
          calibrationProgress: 1,
          calibrationPhase: 'done',
        };
      }

      return {
        actions,
        calibrationDone: false,
        calibrationProgress: progress,
        calibrationPhase: this.calibPhase,
      };
    }

    // Smooth positions with One-Euro filter
    this.lastDetectedAtMs = now;
    const fx = this.xFilter.filter(sample.centerX, now);
    const fTopY = this.topYFilter.filter(sample.topY, now);
    const fCenterY = this.centerYFilter.filter(sample.centerY, now);

    // Zero-lag instantaneous velocities from raw frame-to-frame delta
    let vx = 0;
    let vy = 0;
    if (
      this.prevTimestampMs !== null &&
      this.prevRawX !== null &&
      this.prevRawTopY !== null &&
      this.prevRawCenterY !== null
    ) {
      const dtSec = clamp((now - this.prevTimestampMs) / 1000, 0.008, 0.12);
      vx = (sample.centerX - this.prevRawX) / dtSec;
      const vyTop = (sample.topY - this.prevRawTopY) / dtSec;
      const vyCenter = (sample.centerY - this.prevRawCenterY) / dtSec;
      vy = vyTop * 0.65 + vyCenter * 0.35;
    }

    this.prevTimestampMs = now;
    this.prevRawX = sample.centerX;
    this.prevRawTopY = sample.topY;
    this.prevRawCenterY = sample.centerY;
    this.filteredX = fx;
    this.filteredTopY = fTopY;
    this.filteredCenterY = fCenterY;
    this.vx = vx;
    this.vy = vy;

    // Normalize vertical motion by calibrated bodySpan (capped at 0.48 so close framing
    // never pushes jump/duck thresholds unrealistically far)
    const scale = clamp(this.profile.bodySpan, 0.15, 0.48);
    const invSens = 1 / this.sensitivity;

    const upDisp =
      ((this.profile.neutralTopY - fTopY) * 0.65 +
        (this.profile.neutralCenterY - fCenterY) * 0.35) /
      scale;
    const rawUpDisp =
      ((this.profile.neutralTopY - sample.topY) * 0.65 +
        (this.profile.neutralCenterY - sample.centerY) * 0.35) /
      scale;
    const downDisp = -upDisp;
    const rawDownDisp = -rawUpDisp;

    const upVel = -vy / scale + Math.max(0, -sample.verticalFlux);
    this.lastUpDisp = upDisp;

    // Track consecutive upward velocity frames for soft hops
    if (upVel > 0.85 * invSens) {
      this.upwardStreak++;
    } else {
      this.upwardStreak = 0;
    }

    // Track consecutive lateral velocity frames (plus Frame-1 instant snap for fast sidesteps/hops)
    const snapVelThresh = 0.3 * invSens;
    const instantSnapVelThresh = 0.62 * invSens;
    if (vx < -snapVelThresh) {
      this.lateralLeftStreak++;
      this.lateralRightStreak = 0;
    } else if (vx > snapVelThresh) {
      this.lateralRightStreak++;
      this.lateralLeftStreak = 0;
    } else {
      this.lateralLeftStreak = 0;
      this.lateralRightStreak = 0;
    }

    if (Math.abs(vx) > 0.24 * invSens) {
      this.lastLateralBurstAtMs = now;
    }

    // -----------------------------------------------------------------------
    // 1. LEFT / RIGHT LANE DETECTION FIRST
    //    Runs before jump so sideways hops immediately switch lanes without
    //    firing a false vertical jump!
    // -----------------------------------------------------------------------
    const { enterFrameX, exitFrameX, snapMinFrameX } = this.getLaneThresholds();
    const dxFrame = fx - this.profile.neutralX;
    const rawDxFrame = sample.centerX - this.profile.neutralX;
    this.lastDxNorm = dxFrame / enterFrameX;

    let targetLane: Lane = this.currentLane;
    const fastLeft =
      this.lateralLeftStreak >= 2 || vx < -instantSnapVelThresh;
    const fastRight =
      this.lateralRightStreak >= 2 || vx > instantSnapVelThresh;

    // Direct 2-lane leap pass-through: a strong full-body leap from Far Left -> Far Right
    // (or vice versa) skips straight across without getting caught in Center!
    const leapCrossVel = 0.54 * invSens;

    if (this.currentLane === 0) {
      // Never get pulled back into Left while actively flying Right (and vice versa)!
      if (
        (dxFrame < -enterFrameX && vx <= 0.12) ||
        (fastLeft && rawDxFrame < -snapMinFrameX)
      ) {
        targetLane = -1;
      } else if (
        (dxFrame > enterFrameX && vx >= -0.12) ||
        (fastRight && rawDxFrame > snapMinFrameX)
      ) {
        targetLane = 1;
      }
    } else if (this.currentLane === -1) {
      if (
        (dxFrame > enterFrameX && vx >= -0.12) ||
        (vx > leapCrossVel && rawDxFrame > snapMinFrameX * 0.6)
      ) {
        targetLane = 1;
      } else if (
        (dxFrame > -exitFrameX && vx >= -0.12) ||
        (fastRight && rawDxFrame > -enterFrameX * 1.45)
      ) {
        targetLane = 0;
      }
    } else if (this.currentLane === 1) {
      if (
        (dxFrame < -enterFrameX && vx <= 0.12) ||
        (vx < -leapCrossVel && rawDxFrame < -snapMinFrameX * 0.6)
      ) {
        targetLane = -1;
      } else if (
        (dxFrame < exitFrameX && vx <= 0.12) ||
        (fastLeft && rawDxFrame < enterFrameX * 1.45)
      ) {
        targetLane = 0;
      }
    }

    // Directional lane cooldown:
    // Continuing in the SAME direction (e.g. Left -> Center -> Right in one big leap) has
    // ZERO cooldown penalty, while reversing direction keeps a 140ms anti-bounce guard!
    let laneChangedThisFrame = false;
    if (targetLane !== this.currentLane) {
      const moveDir: -1 | 1 = targetLane > this.currentLane ? 1 : -1;
      const sameDirection = moveDir === this.lastLaneChangeDir;
      const requiredCooldownMs = sameDirection ? 0 : 140;
      if (now - this.lastLaneChangeAtMs >= requiredCooldownMs) {
        this.currentLane = targetLane;
        this.lastLaneChangeAtMs = now;
        this.lastLaneChangeDir = moveDir;
        this.lastLateralBurstAtMs = now;
        laneChangedThisFrame = true;
        actions.push({
          kind: 'lane',
          lane: targetLane,
          source: 'webcam',
          timestampMs: now,
        });
      }
    }

    // -----------------------------------------------------------------------
    // 2. DUCK / CROUCH / FALL-BACK DETECTION
    //    Fast response on Jump -> Duck combos (no 350ms post-jump lockout!),
    //    while still ignoring shallow rising jump knee-bend windups.
    // -----------------------------------------------------------------------
    const duckDeepDisp = 0.34 * invSens;
    const duckModDisp = 0.24 * invSens;
    const duckExitDisp = 0.13 * invSens;
    const justLaunchedJump = now - this.lastJumpAtMs < 180;
    const isRising = vy < -0.1;

    if (!this.isDucking) {
      const belowMod =
        Math.max(downDisp, rawDownDisp) > duckModDisp && !isRising;
      if (belowMod && !justLaunchedJump) {
        if (this.duckCandidateSinceMs === null) {
          this.duckCandidateSinceMs = now;
        }
      } else {
        this.duckCandidateSinceMs = null;
      }

      const sustainedDuck =
        this.duckCandidateSinceMs !== null &&
        now - this.duckCandidateSinceMs >= 65 &&
        Math.max(downDisp, rawDownDisp) > duckModDisp * 0.92 &&
        !isRising;
      const deepInstantDuck =
        !justLaunchedJump &&
        Math.max(downDisp, rawDownDisp) > duckDeepDisp &&
        !isRising;

      if (sustainedDuck || deepInstantDuck) {
        this.isDucking = true;
        this.duckCandidateSinceMs = null;
        this.lastDuckStartAtMs = now;
        actions.push({
          kind: 'duck-start',
          source: 'webcam',
          timestampMs: now,
          strength: Math.max(downDisp, rawDownDisp) / duckDeepDisp,
        });
      }
    } else {
      const heldLongEnough = now - this.lastDuckStartAtMs >= 120;
      if (heldLongEnough && downDisp < duckExitDisp) {
        this.isDucking = false;
        this.lastDuckEndAtMs = now;
        actions.push({
          kind: 'duck-end',
          source: 'webcam',
          timestampMs: now,
        });
      }
    }

    // -----------------------------------------------------------------------
    // 3. JUMP DETECTION
    //    - Instant re-arm on raw landing height so rapid continuous/pogo jumps
    //      NEVER lock out Jump #2!
    //    - Frame-1 launch trigger for crisp athletic takeoffs (cuts 33-66ms lag at 30 FPS).
    //    - Sideways hop suppression keeps lane hops clean with zero false vertical jumps.
    // -----------------------------------------------------------------------
    const jumpRearmDisp = 0.11 * invSens;
    if (!this.jumpArmed && Math.min(upDisp, rawUpDisp) < jumpRearmDisp) {
      this.jumpArmed = true;
    }

    const jumpHeightThresh = 0.2 * invSens;
    const jumpMinDisp = 0.06 * invSens;
    const crispJumpMinDisp = 0.115 * invSens;
    const crispJumpVelThresh = 1.95 * invSens;
    const softJumpVelThresh = 1.35 * invSens;
    // Since jumpArmed already requires physically landing before re-arming, a 140ms
    // debounce prevents glitches without ever dropping rapid continuous pogo jumps!
    const jumpCooldownOk = now - this.lastJumpAtMs >= 140;
    const postDuckStandupGuard = now - this.lastDuckEndAtMs < 220;

    const isSidewaysHop =
      laneChangedThisFrame ||
      Math.abs(vx) > 0.24 * invSens ||
      now - this.lastLaneChangeAtMs < 240 ||
      now - this.lastLateralBurstAtMs < 110;

    if (this.jumpArmed && !this.isDucking && jumpCooldownOk) {
      // Frame-1 instant trigger on unmistakable athletic takeoff (eliminates 30fps streak lag
      // while rejecting small 1-frame landmark glitches)
      const crispLaunch =
        !postDuckStandupGuard &&
        !isSidewaysHop &&
        upVel > crispJumpVelThresh &&
        Math.max(upDisp, rawUpDisp) > crispJumpMinDisp;

      // 2-frame streak trigger for softer hops
      const softLaunch =
        !postDuckStandupGuard &&
        !isSidewaysHop &&
        this.upwardStreak >= 2 &&
        upVel > softJumpVelThresh &&
        Math.max(upDisp, rawUpDisp) > jumpMinDisp;

      // Neutral-gated Chain-Jump: when bouncing repeatedly in rhythm (within 1.15s of prior jump),
      // lower the height bar while STILL requiring crossing clearly above calibrated neutral
      // (so standing up from a duck or standing idle NEVER false-triggers!).
      const inJumpChainWindow = now - this.lastJumpAtMs <= 1150;
      const chainJump =
        inJumpChainWindow &&
        !postDuckStandupGuard &&
        !isSidewaysHop &&
        upVel > 1.05 * invSens &&
        Math.max(upDisp, rawUpDisp) > 0.08 * invSens;

      // Clear airborne height (rising or near apex only — never fires while falling!)
      const clearHeight =
        vy < 0.35 &&
        (isSidewaysHop
          ? upDisp > 0.48 * invSens
          : upDisp > jumpHeightThresh);

      if (crispLaunch || softLaunch || chainJump || clearHeight) {
        this.jumpArmed = false;
        this.lastJumpAtMs = now;
        this.upwardStreak = 0;
        this.duckCandidateSinceMs = null;
        actions.push({
          kind: 'jump',
          source: 'webcam',
          timestampMs: now,
          strength: Math.max(
            upDisp / jumpHeightThresh,
            upVel / crispJumpVelThresh
          ),
        });
      }
    }

    // Gentle vertical baseline drift adaptation only when standing completely still in center
    const calmStanding =
      this.isCalibrated &&
      this.currentLane === 0 &&
      !this.isDucking &&
      this.jumpArmed &&
      Math.abs(upDisp) < 0.06 &&
      Math.abs(dxFrame) < exitFrameX * 0.7 &&
      Math.abs(vy) < 0.08 &&
      Math.abs(vx) < 0.08;

    if (calmStanding) {
      const alpha = 0.005;
      this.profile.neutralTopY += (fTopY - this.profile.neutralTopY) * alpha;
      this.profile.neutralCenterY +=
        (fCenterY - this.profile.neutralCenterY) * alpha;
    }

    return {
      actions,
      calibrationDone: false,
      calibrationProgress: 1,
      calibrationPhase: this.calibPhase,
    };
  }

  /**
   * Live continuous motion intent snapshot used by GameEngine for:
   * 1) Immediate visual lean-preview (0ms connection as shoulders shift weight)
   * 2) Motion-Intent Auto-Complete (honors in-progress real launches on contact,
   *    while crashing honestly with 0ms delay when the player does nothing!)
   */
  getLiveMotionIntent(nowMs: number): LiveMotionIntent {
    const active =
      this.isCalibrated &&
      !this.calibrating &&
      nowMs - this.lastDetectedAtMs < 200;
    const invSens = 1 / this.sensitivity;
    const postDuckGuard = nowMs - this.lastDuckEndAtMs < 220;

    const isRisingForJump =
      active &&
      !this.isDucking &&
      !postDuckGuard &&
      this.vy < -0.52 * invSens &&
      Math.abs(this.vx) < 0.32 * invSens &&
      this.lastUpDisp > -0.05;

    const isDroppingForDuck =
      active &&
      this.vy > 0.42 * invSens &&
      this.lastUpDisp < -0.08 * invSens;

    let shiftingLaneDir: -1 | 0 | 1 = 0;
    if (active) {
      if (this.vx < -0.26 * invSens) shiftingLaneDir = -1;
      else if (this.vx > 0.26 * invSens) shiftingLaneDir = 1;
    }

    return {
      timestampMs: nowMs,
      active,
      vx: this.vx,
      vy: this.vy,
      upDisp: this.lastUpDisp,
      dxNorm: this.lastDxNorm,
      isRisingForJump,
      isDroppingForDuck,
      shiftingLaneDir,
    };
  }

  getDebugState(): GestureDebugState {
    const scale = clamp(this.profile.bodySpan, 0.15, 0.48);
    const invSens = 1 / this.sensitivity;
    const { enterFrameX } = this.getLaneThresholds();
    const jumpOffset = 0.2 * invSens * scale;
    const duckOffset = 0.24 * invSens * scale;

    return {
      lane: this.currentLane,
      isDucking: this.isDucking,
      filteredX: this.filteredX,
      filteredTopY: this.filteredTopY,
      filteredCenterY: this.filteredCenterY,
      vx: this.vx,
      vy: this.vy,
      upDisp: this.lastUpDisp,
      dxNorm: this.lastDxNorm,
      leftBoundaryX: clamp(this.profile.neutralX - enterFrameX, 0.06, 0.46),
      rightBoundaryX: clamp(this.profile.neutralX + enterFrameX, 0.54, 0.94),
      jumpLineY: clamp(this.profile.neutralTopY - jumpOffset, 0.03, 0.9),
      duckLineY: clamp(this.profile.neutralTopY + duckOffset, 0.1, 0.95),
    };
  }
}
