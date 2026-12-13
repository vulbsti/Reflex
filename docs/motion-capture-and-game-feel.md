# Motion Capture & Game-Feel Design Notes

This document records the concrete lessons learned while building and tuning **REFLEX** against real webcam footage and live gameplay screencasts.

The central takeaway: **making a webcam cardio runner feel "instantaneous" is only ~20% computer vision latency and ~80% human biomechanics + game-feel design.**

---

## 1. Vision Pipeline: Why Pose GPU Beats Pure Color/Motion CV in Real Rooms

| Engine | Typical Time | Real-Room Behavior |
| --- | --- | --- |
| **Pose GPU** (`MediaPipe BlazePose Lite`, WebGL GPU on `320×240`) | **~5–6 ms** | **100% frame lock** (`297/297` frames), `±0.003` standing jitter; immune to wall colors, shadows, furniture, and auto-exposure flicker. |
| **Turbo CV** (Pure CPU `96×72` RGB histogram + frame-diff) | **~1–2 ms** | Zero download / offline fallback, but vulnerable to room background color overlap and lighting shifts. |

### Key Capture Optimizations
- **Request low-res, high-FPS video (`320×240`, `ideal: 60fps`)**: Keeps GPU texture upload under `0.5 ms` while giving Pose Lite plenty of spatial detail for torso/head/hip landmarks.
- **Sync inference to `requestVideoFrameCallback`**: Only processes when the camera decodes a genuinely new frame — eliminates wasted duplicate inferences.
- **Anchor on torso (`shoulders + hips + nose`), not wrists**: Waving arms for balance during cardio never pulls horizontal lane position off-center.
- **Cap `bodySpan` to torso height (`[0.15, 0.46]`)**: Early versions computed `shoulderWidth * 1.65` up to `0.62`, which over-inflated close-up framing and pushed the Duck threshold all the way down to the player's stomach.

---

## 2. Human Biomechanics Discoveries (From Real Recordings)

Analyzing real recorded webcam sessions (`30 FPS`, `~5.6 ms` GPU inference) exposed five classic biomechanics traps that break naive pose-to-game mappings:

### A. The Counter-Movement Dip Before Every Jump
Before launching upward, a human naturally bends their knees downward for `~80–120 ms` (`ΔtopY ≈ +0.08`).
- **Naive bug**: A sensitive downward-velocity duck detector fires `DUCK` on the knee-bend windup, which then activates post-duck jump suppression and **swallows the real jump**.
- **Fix**: Reject `duck-start` whenever vertical velocity is already rising (`vy < -0.10`), and require a genuine squat depth (`downDisp > 0.24` held `65 ms`, or deep instant squat `> 0.34`).

### B. Sideways Lane Hops Look Like Mini-Jumps
In cardio play, players often switch lanes by **hopping sideways** rather than stepping flat-footed. Real footage showed sideways hops carry strong lateral velocity (`|vx| = 0.38–0.52`) AND a moderate vertical bounce (`ΔtopY ≈ -0.13`).
- **Naive bug**: Jump detection fires a false vertical `JUMP` at takeoff, while lane detection waits `200–800 ms` until the player lands in the new lane.
- **Fix**: Run **lane detection before jump detection**, snap lanes at takeoff via lateral velocity (`|vx| > 0.30` 2-frame streak, or `> 0.62` Frame-1 instant), and suppress vertical jump triggers during an active sideways hop unless height is unmistakably vertical (`upDisp > 0.48`).

### C. Airborne Double-Jumps on Landing
- **Naive bug**: A fixed `400 ms` cooldown expires while the player is still descending from a big jump (`upDisp > threshold` even though `vy = +2.10` downward), firing a phantom second jump on the way down.
- **Fix**: Use a **`jumpArmed` landing latch** — once a jump triggers, it cannot fire again until raw height returns below `0.11`, and descending frames (`vy >= 0.35`) never trigger height jumps.

### D. Continuous Jumping Fatigue & Re-Arm Lockouts
During rapid continuous jumps ("jump, jump, jump"), two things happen simultaneously:
1. Filtered height lags raw height by 1–2 frames, so gating re-arm on `vy >= -0.35` prevented re-arming during fast touch-and-go bounces.
2. Fatigue / bent knees make Jump #3–#4 slightly lower than Jump #1, and if Jump #2 fired near its apex, a long `240 ms` cooldown dropped Jump #3.
- **Fix**:
  - Re-arm `jumpArmed` immediately on **raw** landing height (`Math.min(upDisp, rawUpDisp) < 0.11`).
  - Keep post-landing debounce tight (`140 ms`, since `jumpArmed` already prevents mid-air re-triggers).
  - Add **Neutral-Gated Chain-Jump**: within `1.15 s` of a previous jump, lower the vertical threshold (`0.08` above neutral + upward velocity) while *still* requiring crossing above calibrated standing neutral (so standing up from a duck — which stops at `0.00` — never false-triggers).

### E. Far-Left ↔ Far-Right Athletic Leaps
- **Naive bug**: A flat lane cooldown (`110 ms`) traps a single giant leap from Far Left (`-1`) to Far Right (`+1`) inside the Center (`0`) lane.
- **Fix**: **Directional lane cooldown** — continuing in the *same* direction (`-1 → 0 → +1`) has **`0 ms` cooldown** (plus direct `-1 ↔ +1` pass-through at high velocity), while *reversing* direction keeps a `140 ms` anti-bounce guard.

### F. One-Euro Filter Parameter Scale & 30 FPS Frame-1 Launches
- Standard mouse-cursor One-Euro parameters (`beta = 0.08`) are tuned for `0..1000 px` coordinates; on normalized `0..1` body coordinates they attenuate takeoff frames by ~80%. Scaling to `minCutoff = 4.5–4.8, beta = 7.0–8.0` keeps standing jitter low with near-zero launch lag.
- Compute instantaneous velocity (`vx`, `vy`) from **raw frame-to-frame deltas**, and allow unambiguous athletic takeoffs to trigger on **Frame 1** (saving `33–66 ms` at `30 FPS` compared to waiting for a 2-frame streak).

---

## 3. Why Calibration Exists & How It Works

Webcam landmarks are reported in normalized camera coordinates (`0..1`), which change dramatically based on:
- How tall you are and how far back you stand from the laptop (`bodySpan`)
- Whether you stand slightly left or right of the camera lens (`neutralX`)
- Camera tilt / laptop screen angle (`neutralTopY`, `neutralCenterY`)

**Calibration captures your personal neutral baseline** (`{ neutralX, neutralTopY, neutralCenterY, bodySpan }`) so every threshold scales cleanly to *your* room and framing:
- **Stillness-Gated Sliding Window**: When you trigger calibration (`Start with Webcam` or `Calibrate (C)`), the engine does **not** lock immediately while you are leaning over your laptop clicking the mouse. Instead, it watches a rolling `~0.75 s` window (`>= 10` detected frames) and waits until both `range(centerX) <= 0.095` and `range(topY) <= 0.075` inside the central standing zone.
- The moment you walk back and stand still for ~0.75 s, it takes the **median** of those calm frames (robust against any 1-frame outlier) and locks your lane dividers, jump line, and duck line directly onto the PiP overlay.
- While playing, if you stand completely still in Center upright, vertical neutral gently adapts (`alpha = 0.005`) to compensate for subtle posture shifts without drifting during squats or jumps.
- **If you skip calibration**: The engine falls back to hardcoded defaults (`neutralX = 0.50, neutralTopY = 0.27, bodySpan = 0.45`), which work decently if you happen to stand dead-center at ~1.8 m, but can make one lane feel closer than the other or place the Jump/Duck lines too high or low if your camera angle differs.

---

## 4. Game-Feel Mechanics That Eliminate "Experiential Lag"

Even with `~6 ms` pose inference, a human body takes **`~300–450 ms`** from seeing an obstacle to completing a full-body push-off (versus `~150 ms` for a keyboard thumb). Designing the game like a keyboard runner makes it *feel* laggy even when tracking is fast.

Five game-feel mechanics bridged that gap without ever feeling glitchy or unearned:

1. **Sync 3D Jump Air-Time to Human Air-Time**
   - A real human cardio jump lasts `~0.50 s`. Our original 3D jump floated for `0.80 s`, causing rapid second jumps to expire in the `160 ms` jump buffer before the avatar even touched down.
   - Tightening jump gravity (`~0.54 s` arc), expanding the jump buffer to `300 ms`, and adding **early-touchdown instant re-jump** (`y <= 0.72` while descending) synchronized continuous jumping to real footwork.

2. **Motion-Intent Auto-Complete (Instead of Post-Contact Slow-Mo)**
   - Post-contact slow-mo ("freeze on crash, then teleport alive 160 ms later") breaks visual trust, disrupts cardio rhythm, and makes real misses feel mushy.
   - Instead, `GestureEngine` streams live motion intent (`isRisingForJump`, `isDroppingForDuck`, `shiftingLaneDir`) every frame. At the exact moment of obstacle contact (with a slightly recessed inner hitbox), if your body is **already actively launching into the right evasive move** (and for monoliths, the adjacent destination lane is verified unblocked), the runner seamlessly completes the **`VAULT!` / `SLIDE!` / `DODGE!`**. If you did nothing or moved the wrong way, impact is instant and honest.

3. **Visual Lean-Preview (Safe Hitbox)**
   - The avatar visibly leans/glides (`±0.42 m`) the instant your shoulders shift weight, giving 0 ms perceived connection, while the physics hitbox stays centered in the active lane so casual standing sway never clips neighboring obstacles.

4. **Human-Paced Choreography & Obstacle Strike-Window Pulse**
   - Normal obstacle beats favor **adjacent 1-lane transitions** (~80%). Whenever a full **Far Left ↔ Far Right** cross spawns, runway spacing automatically stretches by **`1.55×`** to respect full-body travel time.
   - Incoming obstacle arrows (`▲` jump / `▼` duck) pulse visibly as they enter the `140–420 ms` launch window, training your timing right where your eyes are already focused.

5. **3-Heart Stumble Recovery + Shield Recharge**
   - Starting with **`♥♥♥`** (brief `1.35 s` invulnerability blink, speed dip, and combo reset on stumble; recharging 1 heart every `200 m` clean streak) preserves real stakes while keeping cardio workouts flowing instead of halting on a single mistimed bounce.

---

## 5. Diagnostic Workflow That Made Tuning Fast

Building a **1-click 10-second Motion Recorder** (saving both `.webm` video and per-frame `.json` telemetry to gitignored `diagnostics/`) plus replaying recorded sessions directly inside Vitest (`src/tracking/gestureEngine.test.ts`) turned guesswork into deterministic regression testing: every threshold tweak can be verified in `< 300 ms` against real human footage alongside synthetic edge cases.
