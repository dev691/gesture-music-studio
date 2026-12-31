import { describe, expect, it } from 'vitest';
import { buildPhysicalElements } from '../src/ui/physicalStage';
import {
  buildGuidedLesson,
  evaluateStrokeTiming,
  GuidedCoach,
} from '../src/ui/guidedCoach';

describe('GuidedCoach', () => {
  it('builds tailored sequential lessons for each instrument preset', () => {
    const drumJazzEls = buildPhysicalElements('drum-jazz', 'dorian');
    const lesson = buildGuidedLesson('drum-jazz', drumJazzEls, 1500);
    expect(lesson.length).toBe(8);
    expect(lesson[0].elementId).toBe('dj-kick');
    expect(lesson[1].elementId).toBe('dj-jazz-0');
  });

  it('grades stroke timing into PERFECT, GOOD, EARLY, and LATE', () => {
    expect(evaluateStrokeTiming(40).judgment).toBe('PERFECT');
    expect(evaluateStrokeTiming(-250).judgment).toBe('GOOD');
    expect(evaluateStrokeTiming(-600).judgment).toBe('EARLY');
    expect(evaluateStrokeTiming(500).judgment).toBe('LATE');
  });

  it('tracks countdown, accuracy %, score/streak on matching hit, and advances to next cue', () => {
    const pianoEls = buildPhysicalElements('electric-piano', 'major');
    const coach = new GuidedCoach();
    coach.setEnabled(true, 'electric-piano', pianoEls, 1000, 1600);

    const initial = coach.update(1500);
    expect(initial.enabled).toBe(true);
    expect(initial.targetElementId).toBe('piano-0');
    expect(initial.countdownSeconds).toBeCloseTo(1.1, 1);

    // Wrong button strike keeps same target and zero score
    const missed = coach.recordStrikes(['piano-3'], 1600);
    expect(missed).toBe(false);
    expect(coach.update(1600).score).toBe(0);

    // Correct target strike right near targetHitMs (1000 + 1600 = 2600ms) -> PERFECT
    const hit = coach.recordStrikes(['piano-0'], 2550);
    expect(hit).toBe(true);

    const afterHit = coach.update(2600);
    expect(afterHit.score).toBe(25);
    expect(afterHit.streak).toBe(1);
    expect(afterHit.accuracyPercent).toBe(100);
    expect(afterHit.lastJudgment).toBe('PERFECT');
    expect(afterHit.targetElementId).toBe('piano-2');
  });
});
