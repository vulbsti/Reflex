export type MusicTrackId = 'menu' | 'intro' | 'run_main' | 'run_climax' | 'gameover';

export type MusicSourceKind = 'suno-audio' | 'orchestral-synth' | 'idle';

const TRACK_URLS: Record<MusicTrackId, string> = {
  menu: '/audio/intro.mp3',
  intro: '/audio/intro.mp3',
  run_main: '/audio/run_main.mp3',
  run_climax: '/audio/run_climax.mp3',
  gameover: '/audio/gameover.mp3',
};

/**
 * Hybrid adaptive soundtrack engine for Game of Thrones: Beyond the Wall.
 *
 * 1. Automatically plays custom Suno AI MP3 tracks dropped into `public/audio/`:
 *    - `public/audio/intro.mp3`
 *    - `public/audio/run_main.mp3`
 *    - `public/audio/run_climax.mp3`
 *    - `public/audio/gameover.mp3`
 *    with smooth crossfading between intensity layers.
 *
 * 2. When custom Suno MP3s are not yet present, plays an atmospheric, zero-asset
 *    dark-fantasy orchestral Web Audio soundtrack (driving cello ostinato in D minor,
 *    taiko war-drums, northern wind, and low brass drones) so the game sounds epic
 *    out of the box!
 */
export class MusicPlayer {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private muted = false;
  private currentTrack: MusicTrackId | null = null;
  private sourceKind: MusicSourceKind = 'idle';

  // Custom Suno AI HTMLAudio elements + availability probe cache
  private readonly probeCache = new Map<string, boolean>();
  private activeAudio: HTMLAudioElement | null = null;
  private fadingAudio: HTMLAudioElement | null = null;
  private fadeTimer: number | null = null;
  private activeUrl: string | null = null;

  // Procedural orchestral synth loop state
  private synthTimer: number | null = null;
  private synthStep = 0;
  private windNode: AudioBufferSourceNode | null = null;
  private windGain: GainNode | null = null;

  private onSourceChange?: (kind: MusicSourceKind) => void;

  constructor(onSourceChange?: (kind: MusicSourceKind) => void) {
    this.onSourceChange = onSourceChange;
  }

  get musicSource(): MusicSourceKind {
    return this.sourceKind;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.activeAudio) {
      this.activeAudio.muted = muted;
    }
    if (this.fadingAudio) {
      this.fadingAudio.muted = muted;
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : 0.42,
        this.ctx.currentTime,
        0.08
      );
    }
  }

  /**
   * Transitions to the requested musical cue (e.g., intro -> run_main -> run_climax).
   */
  async playCue(track: MusicTrackId): Promise<void> {
    if (this.currentTrack === track) return;
    this.currentTrack = track;

    const url = TRACK_URLS[track];
    const hasCustomTrack = await this.probeAudioUrl(url);

    // Guard against stale async resolution if cue changed while probing
    if (this.currentTrack !== track) return;

    if (hasCustomTrack) {
      this.stopSynth();
      this.playHtmlAudio(url, track !== 'gameover');
      this.setSourceKind('suno-audio');
    } else {
      this.stopHtmlAudio();
      this.startSynthForTrack(track);
      this.setSourceKind('orchestral-synth');
    }
  }

  stop(): void {
    this.currentTrack = null;
    this.stopHtmlAudio();
    this.stopSynth();
    this.setSourceKind('idle');
  }

  private setSourceKind(kind: MusicSourceKind): void {
    if (this.sourceKind !== kind) {
      this.sourceKind = kind;
      this.onSourceChange?.(kind);
    }
  }

  private async probeAudioUrl(url: string): Promise<boolean> {
    const cached = this.probeCache.get(url);
    if (cached !== undefined) return cached;

    try {
      const res = await fetch(url, { method: 'HEAD' });
      const contentType = res.headers.get('content-type') ?? '';
      const ok =
        res.ok &&
        (contentType.includes('audio') ||
          contentType.includes('octet-stream') ||
          contentType === '');
      this.probeCache.set(url, ok);
      return ok;
    } catch {
      this.probeCache.set(url, false);
      return false;
    }
  }

  private playHtmlAudio(url: string, loop: boolean): void {
    // If the exact same track URL is already playing (e.g. menu -> intro), keep it seamless
    if (this.activeAudio && this.activeUrl === url && !this.activeAudio.paused) {
      this.activeAudio.loop = loop;
      return;
    }

    const next = new Audio(url);
    next.loop = loop;
    next.volume = 0;
    next.muted = this.muted;
    next.preload = 'auto';

    const prev = this.activeAudio;
    this.fadingAudio = prev;
    this.activeAudio = next;
    this.activeUrl = url;

    void next.play().catch(() => {
      // Browser autoplay restriction before first click; will resume on next interaction
    });

    if (this.fadeTimer !== null) {
      window.clearInterval(this.fadeTimer);
    }

    const targetVol = 0.55;
    let step = 0;
    const totalSteps = 20;
    this.fadeTimer = window.setInterval(() => {
      step++;
      const frac = Math.min(1, step / totalSteps);
      next.volume = targetVol * frac;
      if (prev) {
        prev.volume = Math.max(0, prev.volume * (1 - frac));
      }
      if (step >= totalSteps) {
        if (prev) {
          prev.pause();
          prev.src = '';
        }
        this.fadingAudio = null;
        if (this.fadeTimer !== null) {
          window.clearInterval(this.fadeTimer);
          this.fadeTimer = null;
        }
      }
    }, 45);
  }

  private stopHtmlAudio(): void {
    if (this.fadeTimer !== null) {
      window.clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }
    if (this.activeAudio) {
      this.activeAudio.pause();
      this.activeAudio = null;
    }
    if (this.fadingAudio) {
      this.fadingAudio.pause();
      this.fadingAudio = null;
    }
    this.activeUrl = null;
  }

  // ---------------- BUILT-IN ORCHESTRAL SYNTH FALLBACK ----------------

  private ensureContext(): AudioContext | null {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.42;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private startWindBed(ctx: AudioContext, intensity: number): void {
    if (!this.masterGain) return;
    if (!this.windNode) {
      const bufferLen = ctx.sampleRate * 3;
      const buffer = ctx.createBuffer(1, bufferLen, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < bufferLen; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.03 * white) / 1.03;
        data[i] = last * 2.8;
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 460;
      filter.Q.value = 1.6;

      const gain = ctx.createGain();
      gain.gain.value = intensity;

      src.connect(filter).connect(gain).connect(this.masterGain);
      src.start();
      this.windNode = src;
      this.windGain = gain;
    } else if (this.windGain) {
      this.windGain.gain.setTargetAtTime(intensity, ctx.currentTime, 0.4);
    }
  }

  private startSynthForTrack(track: MusicTrackId): void {
    this.stopSynth(false);
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    this.startWindBed(
      ctx,
      track === 'run_climax' ? 0.14 : track === 'intro' ? 0.11 : 0.08
    );

    if (track === 'gameover') {
      // Somber low cello & brass lament in D minor
      this.playCelloNote(ctx, 146.83, 1.4, 0.24); // D3
      window.setTimeout(() => {
        if (this.currentTrack === 'gameover') {
          this.playCelloNote(ctx, 130.81, 1.4, 0.2); // C3
        }
      }, 620);
      window.setTimeout(() => {
        if (this.currentTrack === 'gameover') {
          this.playCelloNote(ctx, 110.0, 2.2, 0.24); // A2
        }
      }, 1250);
      return;
    }

    // D-minor heroic/dark fantasy cello ostinato inspired by northern medieval scores
    // Notes in Hz (D2, A2, F2, G2, Bb2, C3, D3, F3, G3, A3)
    const introPattern = [
      146.83, 0, 220.0, 0, 174.61, 196.0, 146.83, 0,
      130.81, 0, 196.0, 0, 174.61, 164.81, 146.83, 0,
    ];
    const runPattern = [
      146.83, 220.0, 174.61, 196.0, 146.83, 220.0, 174.61, 196.0,
      116.54, 174.61, 146.83, 164.81, 130.81, 196.0, 164.81, 174.61,
    ];
    const climaxPattern = [
      146.83, 220.0, 261.63, 220.0, 174.61, 220.0, 196.0, 174.61,
      116.54, 174.61, 220.0, 174.61, 130.81, 196.0, 233.08, 196.0,
    ];

    const stepMs =
      track === 'run_climax'
        ? 148
        : track === 'run_main'
          ? 168
          : 260;

    const pattern =
      track === 'run_climax'
        ? climaxPattern
        : track === 'run_main'
          ? runPattern
          : introPattern;

    this.synthStep = 0;

    const tick = () => {
      if (!this.ctx || !this.masterGain || this.muted) return;
      const idx = this.synthStep % pattern.length;
      const freq = pattern[idx];
      const now = this.ctx.currentTime;

      if (freq > 0) {
        // Driving bowed cello pulse
        this.playCelloNote(
          this.ctx,
          freq,
          (stepMs / 1000) * 1.15,
          track === 'run_climax' ? 0.16 : 0.13
        );
      }

      // Deep bass drone on bar boundaries
      if (idx === 0 || idx === 8) {
        const bassFreq = idx === 0 ? 73.42 : 58.27; // D2 -> Bb1
        this.playCelloNote(this.ctx, bassFreq, (stepMs / 1000) * 7.5, 0.19);
      }

      // War drums during active run
      if (track === 'run_main' || track === 'run_climax') {
        if (idx % 4 === 0) {
          this.playWarDrum(this.ctx, now, 86, 0.32);
        } else if (track === 'run_climax' && idx % 2 === 1) {
          this.playWarDrum(this.ctx, now, 130, 0.14);
        } else if (idx % 4 === 2) {
          this.playWarDrum(this.ctx, now, 118, 0.18);
        }
      } else if (track === 'intro' && idx % 8 === 0) {
        this.playWarDrum(this.ctx, now, 68, 0.24);
      }

      // High soaring string counter-melody during climax
      if (track === 'run_climax' && idx % 4 === 0) {
        const leadNotes = [293.66, 349.23, 392.0, 329.63];
        const lead = leadNotes[(Math.floor(this.synthStep / 4)) % leadNotes.length];
        this.playCelloNote(this.ctx, lead, (stepMs / 1000) * 3.6, 0.085);
      }

      this.synthStep++;
    };

    tick();
    this.synthTimer = window.setInterval(tick, stepMs);
  }

  private playCelloNote(
    ctx: AudioContext,
    freq: number,
    durSec: number,
    vol: number
  ): void {
    if (!this.masterGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, now);
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 1.003, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(1400, freq * 3.6), now);
    filter.Q.value = 1.8;

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.035);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durSec);

    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain).connect(this.masterGain);

    osc.start(now);
    osc2.start(now);
    osc.stop(now + durSec + 0.04);
    osc2.stop(now + durSec + 0.04);
  }

  private playWarDrum(
    ctx: AudioContext,
    now: number,
    startFreq: number,
    vol: number
  ): void {
    if (!this.masterGain) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.18);

    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  private stopSynth(stopWind = true): void {
    if (this.synthTimer !== null) {
      window.clearInterval(this.synthTimer);
      this.synthTimer = null;
    }
    if (stopWind && this.windNode) {
      try {
        this.windNode.stop();
      } catch {
        // already stopped
      }
      this.windNode = null;
      this.windGain = null;
    }
  }

  dispose(): void {
    this.stop();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
