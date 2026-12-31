import type { InstrumentPreset } from '../shared/contracts';
import type { PhysicalElementDef } from './physicalStage';

export interface GuidedStep {
  elementId: string;
  label: string;
  intervalMs: number;
}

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
  feedbackText: string;
}

const DEFAULT_STEP_INTERVAL_MS = 1800;
const GRACE_AFTER_ZERO_MS = 900;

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
 * Pure step-by-step countdown & hit evaluation controller for Guided Learning mode.
 */
export class GuidedCoach {
  private enabled = false;
  private steps: GuidedStep[] = [];
  private stepIndex = 0;
  private stepStartedMs = 0;
  private score = 0;
  private streak = 0;
  private feedbackText = 'Ready';

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(
    enabled: boolean,
    preset: InstrumentPreset,
    elements: readonly PhysicalElementDef[],
    nowMs = performance.now()
  ): void {
    this.enabled = enabled;
    this.score = 0;
    this.streak = 0;
    this.stepIndex = 0;
    this.stepStartedMs = nowMs;
    this.steps = buildGuidedLesson(preset, elements);
    this.feedbackText = enabled ? 'Follow the glow!' : 'Off';
  }

  public setLesson(
    preset: InstrumentPreset,
    elements: readonly PhysicalElementDef[],
    nowMs = performance.now()
  ): void {
    this.steps = buildGuidedLesson(preset, elements);
    this.stepIndex = 0;
    this.stepStartedMs = nowMs;
  }

  public recordStrikes(struckElementIds: readonly string[], nowMs = performance.now()): boolean {
    if (!this.enabled || this.steps.length === 0 || struckElementIds.length === 0) {
      return false;
    }

    const currentStep = this.steps[this.stepIndex];
    if (!currentStep) return false;

    if (struckElementIds.includes(currentStep.elementId)) {
      this.score += 10 + Math.min(20, this.streak * 2);
      this.streak += 1;
      this.feedbackText = `Nice! ${currentStep.label}`;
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
        feedbackText: 'Guide Off'
      };
    }

    const currentStep = this.steps[this.stepIndex];
    const elapsed = Math.max(0, nowMs - this.stepStartedMs);

    if (elapsed >= currentStep.intervalMs + GRACE_AFTER_ZERO_MS) {
      this.streak = 0;
      this.feedbackText = `Next: ${this.steps[(this.stepIndex + 1) % this.steps.length].label}`;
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
      isHitWindow: remainingMs <= 450,
      score: this.score,
      streak: this.streak,
      feedbackText: remainingMs <= 300 ? `STRIKE ${active.label}!` : this.feedbackText
    };
  }

  private advanceStep(nowMs: number): void {
    this.stepIndex = (this.stepIndex + 1) % this.steps.length;
    this.stepStartedMs = nowMs;
  }
}
