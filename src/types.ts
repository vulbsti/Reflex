export type Lane = -1 | 0 | 1;

export type TrackerEngineId = 'turbo-cv' | 'pose-lite-gpu';

export type GameMode =
  | 'menu'
  | 'calibrating'
  | 'intro'
  | 'playing'
  | 'paused'
  | 'gameover';

export interface IntroBeat {
  kicker: string;
  title: string;
  subtitle: string;
  progress: number; // 0..1 across full cinematic
  phase: 'wall' | 'night-king' | 'viserion' | 'handoff';
}

export type ActionKind = 'jump' | 'duck-start' | 'duck-end' | 'lane';

export interface PlayerActionEvent {
  kind: ActionKind;
  lane?: Lane;
  source: 'webcam' | 'keyboard';
  timestampMs: number;
  strength?: number;
}

export interface LandmarkPoint {
  x: number; // mirrored 0..1 (0 = player's left, 1 = player's right)
  y: number; // 0..1 (0 = top, 1 = bottom)
  name?: string;
}

export interface BoundingBox {
  x: number; // mirrored 0..1
  y: number;
  w: number;
  h: number;
}

export interface BodySample {
  timestampMs: number;
  detected: boolean;
  confidence: number; // 0..1
  centerX: number; // mirrored 0..1
  topY: number; // head/top-of-torso 0..1 (smaller = higher)
  centerY: number; // shoulders/upper-torso vertical anchor 0..1
  bodySpan: number; // normalized vertical/width body scale for distance adaptation
  verticalFlux: number; // negative = upward impulse, positive = downward impulse
  horizontalFlux: number; // negative = moving left, positive = moving right
  landmarks?: LandmarkPoint[];
  bbox?: BoundingBox;
  processMs: number;
}

export interface CalibrationProfile {
  neutralX: number;
  neutralTopY: number;
  neutralCenterY: number;
  bodySpan: number;
  calibratedAtMs: number;
}

export interface TrackerTelemetry {
  engine: TrackerEngineId;
  active: boolean;
  loading: boolean;
  error?: string;
  processMs: number;
  avgProcessMs: number;
  fps: number;
  detected: boolean;
  confidence: number;
  lane: Lane;
  isDucking: boolean;
  lastTriggerLabel: string;
  lastTriggerAtMs: number;
}

export interface CardioStats {
  jumps: number;
  ducks: number;
  dodges: number;
  kcal: number;
}

export interface LiveMotionIntent {
  timestampMs: number;
  active: boolean;
  vx: number; // mirrored frame-widths/sec (+ right, - left)
  vy: number; // normalized Y/sec (- up, + down)
  upDisp: number; // + above neutral, - below neutral
  dxNorm: number; // signed offset relative to lane threshold (-1..+1 inside center)
  isRisingForJump: boolean;
  isDroppingForDuck: boolean;
  shiftingLaneDir: -1 | 0 | 1;
}

export interface GameSnapshot {
  mode: GameMode;
  score: number;
  bestScore: number;
  distanceM: number;
  speedMultiplier: number;
  comboMultiplier: number;
  coins: number;
  lane: Lane;
  hearts: number;
  maxHearts: number;
  cardio: CardioStats;
}
