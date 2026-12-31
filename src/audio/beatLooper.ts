import type { PhysicalTriggerSpec } from '../shared/contracts';

export type BeatLooperMode = 'idle' | 'armed' | 'recording' | 'playing';

export interface RecordedBeatHit {
  offsetMs: number;
  trigger: PhysicalTriggerSpec;
}

export interface BeatLooperState {
  mode: BeatLooperMode;
  loopDurationMs: number;
  eventCount: number;
  elapsedMs: number;
}

const MIN_LOOP_MS = 1000;
const DEFAULT_LOOP_MS = 2000;
const MAX_LOOP_MS = 8000;

/**
 * Pure, deterministic state machine for 1-click Record -> Continuous Loop -> Double-click Stop.
 */
export class BeatLooper {
  private mode: BeatLooperMode = 'idle';
  private events: RecordedBeatHit[] = [];
  private recordStartMs = 0;
  private loopStartMs = 0;
  private readonly configuredDefaultLoopMs: number;
  private loopDurationMs = DEFAULT_LOOP_MS;
  private lastTickOffsetMs = -1;
  private onStateChange?: (state: BeatLooperState) => void;

  constructor(options?: {
    defaultLoopMs?: number;
    onStateChange?: (state: BeatLooperState) => void;
  }) {
    this.configuredDefaultLoopMs =
      options?.defaultLoopMs && options.defaultLoopMs >= MIN_LOOP_MS
        ? Math.min(MAX_LOOP_MS, options.defaultLoopMs)
        : DEFAULT_LOOP_MS;
    this.loopDurationMs = this.configuredDefaultLoopMs;
    this.onStateChange = options?.onStateChange;
  }

  public getState(nowMs = Date.now()): BeatLooperState {
    let elapsedMs = 0;
    if (this.mode === 'recording') {
      elapsedMs = Math.max(0, nowMs - this.recordStartMs);
    } else if (this.mode === 'playing' && this.loopDurationMs > 0) {
      elapsedMs = ((nowMs - this.loopStartMs) % this.loopDurationMs + this.loopDurationMs) % this.loopDurationMs;
    }
    return {
      mode: this.mode,
      loopDurationMs: this.loopDurationMs,
      eventCount: this.events.length,
      elapsedMs
    };
  }

  /**
   * Single click / activation:
   * - idle -> armed (waiting for first beat/hit; auto-loops within default bar)
   * - armed -> idle (cancel if nothing played yet)
   * - recording -> locks loop right away (clamped >= 1000ms) & starts continuous playback
   * - playing -> arms overdub recording while keeping playback rolling
   */
  public activate(nowMs = Date.now()): BeatLooperState {
    if (this.mode === 'idle') {
      this.mode = 'armed';
      this.events = [];
      this.loopDurationMs = this.configuredDefaultLoopMs;
    } else if (this.mode === 'armed') {
      this.mode = 'idle';
    } else if (this.mode === 'recording') {
      this.finalizeRecording(nowMs);
    } else if (this.mode === 'playing') {
      this.mode = 'recording';
      this.recordStartMs = nowMs;
    }
    const state = this.getState(nowMs);
    this.onStateChange?.(state);
    return state;
  }

  /**
   * Double-click / explicit stop: immediately stops continuous playback and clears loop.
   */
  public stopAndClear(nowMs = Date.now()): BeatLooperState {
    this.mode = 'idle';
    this.events = [];
    this.lastTickOffsetMs = -1;
    const state = this.getState(nowMs);
    this.onStateChange?.(state);
    return state;
  }

  /**
   * Records incoming strikes/clicks when armed or recording.
   */
  public recordTriggers(triggers: PhysicalTriggerSpec[], nowMs = Date.now()): void {
    if (triggers.length === 0) return;
    if (this.mode !== 'armed' && this.mode !== 'recording') return;

    if (this.mode === 'armed') {
      this.mode = 'recording';
      this.recordStartMs = nowMs;
      this.events = [];
    }

    const offsetMs = Math.max(0, (nowMs - this.recordStartMs) % this.loopDurationMs);
    for (const trigger of triggers) {
      this.events.push({
        offsetMs,
        trigger: { ...trigger }
      });
    }
    this.onStateChange?.(this.getState(nowMs));
  }

  /**
   * Advances looper clock each animation/audio tick and returns any recorded triggers due right now.
   */
  public tick(nowMs = Date.now()): PhysicalTriggerSpec[] {
    if (this.mode === 'recording') {
      const elapsed = nowMs - this.recordStartMs;
      if (elapsed >= this.loopDurationMs) {
        this.finalizeRecording(nowMs);
      }
      return [];
    }

    if (this.mode !== 'playing' || this.events.length === 0 || this.loopDurationMs <= 0) {
      return [];
    }

    const currentOffset =
      ((nowMs - this.loopStartMs) % this.loopDurationMs + this.loopDurationMs) %
      this.loopDurationMs;
    const prevOffset = this.lastTickOffsetMs;
    this.lastTickOffsetMs = currentOffset;

    if (prevOffset < 0) {
      return this.events
        .filter((ev) => ev.offsetMs % this.loopDurationMs === 0)
        .map((ev) => ev.trigger);
    }

    const due: PhysicalTriggerSpec[] = [];
    for (const ev of this.events) {
      const offset = ev.offsetMs % this.loopDurationMs;
      const firedNormal = prevOffset <= currentOffset && offset > prevOffset && offset <= currentOffset;
      const firedWrap = prevOffset > currentOffset && (offset > prevOffset || offset <= currentOffset);
      if (firedNormal || firedWrap) {
        due.push(ev.trigger);
      }
    }
    return due;
  }

  private finalizeRecording(nowMs: number): void {
    if (this.events.length === 0) {
      this.mode = 'idle';
      this.onStateChange?.(this.getState(nowMs));
      return;
    }
    const elapsed = Math.max(MIN_LOOP_MS, nowMs - this.recordStartMs);
    this.loopDurationMs = Math.min(MAX_LOOP_MS, Math.max(MIN_LOOP_MS, elapsed));
    this.mode = 'playing';
    this.loopStartMs = nowMs;
    this.lastTickOffsetMs = -1;
    this.onStateChange?.(this.getState(nowMs));
  }
}
