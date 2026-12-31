import type { InstrumentPreset } from '../shared/contracts';
import type { PhysicalElementDef } from './physicalStage';

export interface GuidedStep {
  elementId: string;
  label: string;
  intervalMs: number;
}

export type StrokeJudgment = 'PERFECT' | 'GOOD' | 'EARLY' | 'LATE' | 'MISS' | 'READY';

export interface GuidedHudState {
  enabled: boolean;
  targetElementId: string | null;
  nextElementId: string | null;
  targetLabel: string;
  countdownSeconds: number;
  progressNorm: number;
  isHitWindow: boolean;
  score: number;
  streak: number;
  accuracyPercent: number;
  lastJudgment: StrokeJudgment;
  feedbackText: string;
}

const DEFAULT_STEP_INTERVAL_MS = 1600;
const GRACE_AFTER_ZERO_MS = 750;

/**
 * Grades a stroke timing delta `(nowMs - targetHitMs)` into PERFECT / GOOD / EARLY / LATE.
 */
export function evaluateStrokeTiming(deltaMs: number): {
  judgment: Exclude<StrokeJudgment, 'MISS' | 'READY'>;
  points: number;
  accuracyWeight: number;
} {
  const absDelta = Math.abs(deltaMs);
  if (absDelta <= 180) {
    return { judgment: 'PERFECT', points: 25, accuracyWeight: 1 };
  }
  if (absDelta <= 380) {
    return { judgment: 'GOOD', points: 15, accuracyWeight: 0.8 };
  }
  if (deltaMs < 0) {
    return { judgment: 'EARLY', points: 8, accuracyWeight: 0.5 };
  }
  return { judgment: 'LATE', points: 8, accuracyWeight: 0.5 };
}

/**
 * Generates a musical sequence of target element IDs tailored to each
 * physical instrument layout (`drum-jazz`, `drum-kit`, `electric-piano`, etc.).
 */
export function buildGuidedLesson(
  preset: InstrumentPreset,
  elements: readonly PhysicalElementDef[],
  stepIntervalMs: number = DEFAULT_STEP_INTERVAL_MS
): GuidedStep[] {
  if (elements.length === 0) return [];

  const byId = new Map(elements.map((el) => [el.id, el]));
  const pick = (ids: string[]): GuidedStep[] =>
    ids
      .map((id) => byId.get(id))
      .filter((el): el is PhysicalElementDef => Boolean(el))
      .map((el) => ({
        elementId: el.id,
        label: el.label,
        intervalMs: stepIntervalMs
      }));

  switch (preset) {
    case 'dj-pad': {
      const seq = pick([
        'dj-808',
        'dj-clap',
        'dj-hat-roll',
        'dj-stab',
        'dj-808',
        'dj-snare',
        'dj-acid',
        'dj-impact'
      ]);
      if (seq.length > 0) return seq;
      break;
    }
    case 'drum-jazz': {
      const seq = pick([
        'dj-kick',
        'dj-jazz-0',
        'dj-snare',
        'dj-hihat',
        'dj-jazz-1',
        'dj-kick',
        'dj-tom',
        'dj-jazz-2'
      ]);
      if (seq.length > 0) return seq;
      break;
    }
    case 'drum-kit': {
      const seq = pick([
        'dk-kick',
        'dk-hihat',
        'dk-snare',
        'dk-hihat',
        'dk-kick',
        'dk-tom',
        'dk-snare',
        'dk-crash'
      ]);
      if (seq.length > 0) return seq;
      break;
    }
    case 'electric-piano':
    case 'plucked-harp': {
      const indices = [0, 2, 4, 5, 4, 2, 1, 0].filter((i) => i < elements.length);
      return indices.map((i) => ({
        elementId: elements[i].id,
        label: elements[i].label,
        intervalMs: stepIntervalMs
      }));
    }
    case 'bass-lead':
    case 'warm-pad': {
      const indices = [0, 3, 4, 2, 1, 0].filter((i) => i < elements.length);
      return indices.map((i) => ({
        elementId: elements[i].id,
        label: elements[i].label,
        intervalMs: stepIntervalMs
      }));
    }
  }

  return elements.map((el) => ({
    elementId: el.id,
    label: el.label,
    intervalMs: stepIntervalMs
  }));
}

/**
 * Step-by-step countdown, live song beat sync, and stroke timing analyzer
 * for Guided Learning mode.
 */
export class GuidedCoach {
  private enabled = false;
  private steps: GuidedStep[] = [];
  private stepIndex = 0;
  private stepStartedMs = 0;
  private score = 0;
  private streak = 0;
  private totalAttempts = 0;
  private accuracySum = 0;
  private lastJudgment: StrokeJudgment = 'READY';
  private feedbackText = 'Ready';
  private stepIntervalMs = DEFAULT_STEP_INTERVAL_MS;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(
    enabled: boolean,
    preset: InstrumentPreset,
    elements: readonly PhysicalElementDef[],
    nowMs = performance.now(),
    stepIntervalMs: number = DEFAULT_STEP_INTERVAL_MS
  ): void {
    this.enabled = enabled;
    this.score = 0;
    this.streak = 0;
    this.totalAttempts = 0;
    this.accuracySum = 0;
    this.lastJudgment = 'READY';
    this.stepIndex = 0;
    this.stepStartedMs = nowMs;
    this.stepIntervalMs = Math.max(600, stepIntervalMs);
    this.steps = buildGuidedLesson(preset, elements, this.stepIntervalMs);
    this.feedbackText = enabled ? 'Follow the beat!' : 'Off';
  }

  public setLesson(
    preset: InstrumentPreset,
    elements: readonly PhysicalElementDef[],
    nowMs = performance.now(),
    stepIntervalMs: number = this.stepIntervalMs
  ): void {
    this.stepIntervalMs = Math.max(600, stepIntervalMs);
    this.steps = buildGuidedLesson(preset, elements, this.stepIntervalMs);
    this.stepIndex = 0;
    this.stepStartedMs = nowMs;
  }

  public syncStepIntervalMs(nextIntervalMs: number): void {
    const clamped = Math.max(600, Math.min(2600, nextIntervalMs));
    if (Math.abs(clamped - this.stepIntervalMs) < 40) return;
    this.stepIntervalMs = clamped;
    for (const step of this.steps) {
      step.intervalMs = clamped;
    }
  }

  public recordStrikes(struckElementIds: readonly string[], nowMs = performance.now()): boolean {
    if (!this.enabled || this.steps.length === 0 || struckElementIds.length === 0) {
      return false;
    }

    const currentStep = this.steps[this.stepIndex];
    if (!currentStep) return false;

    if (struckElementIds.includes(currentStep.elementId)) {
      const targetHitMs = this.stepStartedMs + currentStep.intervalMs;
      const deltaMs = nowMs - targetHitMs;
      const { judgment, points, accuracyWeight } = evaluateStrokeTiming(deltaMs);

      this.totalAttempts += 1;
      this.accuracySum += accuracyWeight;
      this.lastJudgment = judgment;
      this.score += points + Math.min(20, this.streak * 2);
      this.streak += 1;
      this.feedbackText = `${judgment}! ${currentStep.label}`;
      this.advanceStep(nowMs);
      return true;
    }

    return false;
  }

  public update(nowMs = performance.now()): GuidedHudState {
    if (!this.enabled || this.steps.length === 0) {
      return {
        enabled: false,
        targetElementId: null,
        nextElementId: null,
        targetLabel: '--',
        countdownSeconds: 0,
        progressNorm: 0,
        isHitWindow: false,
        score: this.score,
        streak: this.streak,
        accuracyPercent: this.getAccuracyPercent(),
        lastJudgment: this.lastJudgment,
        feedbackText: 'Guide Off'
      };
    }

    const currentStep = this.steps[this.stepIndex];
    const elapsed = Math.max(0, nowMs - this.stepStartedMs);

    if (elapsed >= currentStep.intervalMs + GRACE_AFTER_ZERO_MS) {
      this.streak = 0;
      this.totalAttempts += 1;
      this.lastJudgment = 'MISS';
      this.feedbackText = `Missed ${currentStep.label}`;
      this.advanceStep(nowMs);
    }

    const active = this.steps[this.stepIndex];
    const next = this.steps[(this.stepIndex + 1) % this.steps.length];
    const activeElapsed = Math.max(0, nowMs - this.stepStartedMs);
    const remainingMs = Math.max(0, active.intervalMs - activeElapsed);
    const progressNorm = Math.min(1, activeElapsed / active.intervalMs);

    return {
      enabled: true,
      targetElementId: active.elementId,
      nextElementId: next ? next.elementId : null,
      targetLabel: active.label,
      countdownSeconds: Number((remainingMs / 1000).toFixed(1)),
      progressNorm,
      isHitWindow: remainingMs <= 380,
      score: this.score,
      streak: this.streak,
      accuracyPercent: this.getAccuracyPercent(),
      lastJudgment: this.lastJudgment,
      feedbackText: remainingMs <= 260 ? `STRIKE ${active.label}!` : this.feedbackText
    };
  }

  private getAccuracyPercent(): number {
    if (this.totalAttempts === 0) return 100;
    return Math.round((this.accuracySum / this.totalAttempts) * 100);
  }

  private advanceStep(nowMs: number): void {
    this.stepIndex = (this.stepIndex + 1) % this.steps.length;
    this.stepStartedMs = nowMs;
  }
}
