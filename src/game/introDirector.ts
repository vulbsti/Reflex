import type { IntroBeat } from '../types';

export interface IntroCameraPose {
  posX: number;
  posY: number;
  posZ: number;
  lookX: number;
  lookY: number;
  lookZ: number;
  fov: number;
  nightKingRaise: number; // 0..1 arm raise animation
  wightEyesGlow: number; // 0..1 ignition of the army's blue eyes
  viserionPass: number; // 0..1 dragon swoop across the moon
  viserionFire: boolean;
  jonReadyPose: number; // 0..1 Jon crouching/launching into sprint
  beat: IntroBeat;
}

export interface IntroAudioCallbacks {
  onHornBlast?: (blastNumber: 1 | 2 | 3) => void;
  onNightKingRise?: () => void;
  onDragonRoar?: () => void;
}

export const INTRO_DURATION_SEC = 11.8;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(t: number): number {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

function smootherstep(t: number): number {
  const x = clamp01(t);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Real-time 3D "Vice City / Prestige HBO" opening story director.
 * Orchestrates 4 cinematic shots and seamlessly eases into the exact gameplay
 * camera pose (0, 4.25, 7.6) looking at (0, 1.35, -18) so gameplay begins
 * with zero hard cut.
 */
export class IntroDirector {
  private elapsed = 0;
  private active = false;
  private firedNightKing = false;
  private firedDragon = false;
  private firedHorns = [false, false, false];

  get isActive(): boolean {
    return this.active;
  }

  get progress(): number {
    return clamp01(this.elapsed / INTRO_DURATION_SEC);
  }

  start(): void {
    this.elapsed = 0;
    this.active = true;
    this.firedNightKing = false;
    this.firedDragon = false;
    this.firedHorns = [false, false, false];
  }

  stop(): void {
    this.active = false;
  }

  /**
   * Advances the opening cutscene. Returns `true` when the cutscene completes
   * and gameplay should seamlessly take over.
   */
  update(dt: number, audio?: IntroAudioCallbacks): boolean {
    if (!this.active) return false;
    this.elapsed += dt;

    // Timed cinematic audio cues
    if (!this.firedHorns[0] && this.elapsed >= 0.45) {
      this.firedHorns[0] = true;
      audio?.onHornBlast?.(1);
    }
    if (!this.firedNightKing && this.elapsed >= 3.3) {
      this.firedNightKing = true;
      audio?.onNightKingRise?.();
    }
    if (!this.firedDragon && this.elapsed >= 6.45) {
      this.firedDragon = true;
      audio?.onDragonRoar?.();
    }
    if (!this.firedHorns[1] && this.elapsed >= 9.25) {
      this.firedHorns[1] = true;
      audio?.onHornBlast?.(2);
    }
    if (!this.firedHorns[2] && this.elapsed >= 10.35) {
      this.firedHorns[2] = true;
      audio?.onHornBlast?.(3);
    }

    if (this.elapsed >= INTRO_DURATION_SEC) {
      this.active = false;
      return true;
    }
    return false;
  }

  getPose(): IntroCameraPose {
    const t = this.elapsed;
    const progress = clamp01(t / INTRO_DURATION_SEC);

    // SHOT 1 (0.0s -> 3.2s): High crane sweep over the Frozen North toward The Wall
    if (t < 3.2) {
      const u = smoothstep(t / 3.2);
      return {
        posX: lerp(-16, 11, u),
        posY: lerp(18.5, 11.2, u),
        posZ: lerp(-12, -28, u),
        lookX: lerp(0, 0, u),
        lookY: lerp(13, 9.5, u),
        lookZ: -128,
        fov: lerp(54, 60, u),
        nightKingRaise: 0,
        wightEyesGlow: 0.25,
        viserionPass: 0,
        viserionFire: false,
        jonReadyPose: 0,
        beat: {
          kicker: 'THE LANDS OF ALWAYS WINTER',
          title: 'BEYOND THE WALL',
          subtitle: 'Hardhome has fallen. Castle Black lies leagues to the south.',
          progress,
          phase: 'wall',
        },
      };
    }

    // SHOT 2 (3.2s -> 6.3s): Low menacing push-in on the Night King raising the Dead
    if (t < 6.3) {
      const u = smoothstep((t - 3.2) / 3.1);
      return {
        posX: lerp(-4.2, 2.8, u),
        posY: lerp(2.2, 2.85, u),
        posZ: lerp(0.8, 1.85, u),
        lookX: 0,
        lookY: lerp(1.75, 2.35, u),
        lookZ: 5.2,
        fov: lerp(48, 55, u),
        nightKingRaise: smootherstep((t - 3.4) / 2.2),
        wightEyesGlow: smoothstep((t - 3.6) / 1.9),
        viserionPass: 0,
        viserionFire: false,
        jonReadyPose: 0.2,
        beat: {
          kicker: 'WINTER IS HERE',
          title: 'THE NIGHT KING RISES',
          subtitle: 'One horn for rangers. Two for wildlings. Three for White Walkers.',
          progress,
          phase: 'night-king',
        },
      };
    }

    // SHOT 3 (6.3s -> 9.2s): Viserion swoops across the blood-cold northern sky breathing blue fire
    if (t < 9.2) {
      const u = smoothstep((t - 6.3) / 2.9);
      return {
        posX: lerp(6.5, -5.0, u),
        posY: lerp(3.4, 6.2, u),
        posZ: lerp(6.0, 2.5, u),
        lookX: lerp(-18, 16, u),
        lookY: lerp(11.5, 13.5, u),
        lookZ: lerp(-48, -32, u),
        fov: lerp(64, 68, u),
        nightKingRaise: 1,
        wightEyesGlow: 1,
        viserionPass: clamp01((t - 6.3) / 2.9),
        viserionFire: t >= 7.0 && t <= 8.75,
        jonReadyPose: 0.55,
        beat: {
          kicker: 'FIRE MADE ICE',
          title: 'VISERION AWAKENS',
          subtitle: 'Carry the Dragonglass to Castle Black before the dead claim you.',
          progress,
          phase: 'viserion',
        },
      };
    }

    // SHOT 4 (9.2s -> 11.8s): Seamless sweep behind Jon Snow's shoulders into exact gameplay camera!
    const u = smootherstep((t - 9.2) / (INTRO_DURATION_SEC - 9.2));
    return {
      posX: lerp(-4.5, 0, u),
      posY: lerp(2.1, 4.25, u),
      posZ: lerp(3.2, 7.6, u),
      lookX: lerp(0, 0, u),
      lookY: lerp(1.55, 1.35, u),
      lookZ: lerp(-6, -18, u),
      fov: lerp(54, 60, u),
      nightKingRaise: lerp(1, 0.2, u),
      wightEyesGlow: 1,
      viserionPass: 1,
      viserionFire: false,
      jonReadyPose: u,
      beat: {
        kicker: 'THREE BLASTS OF THE HORN',
        title: 'RUN FOR THE WALL',
        subtitle: 'Dodge glacial monoliths · Jump fire barricades · Duck frost arches',
        progress,
        phase: 'handoff',
      },
    };
  }
}
