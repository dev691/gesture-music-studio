import { describe, expect, it } from 'vitest';
import { buildPhysicalElements } from '../src/ui/physicalStage';
import { buildGuidedLesson, GuidedCoach } from '../src/ui/guidedCoach';

describe('GuidedCoach', () => {
  it('builds tailored sequential lessons for each instrument preset', () => {
    const drumJazzEls = buildPhysicalElements('drum-jazz', 'dorian');
    const lesson = buildGuidedLesson('drum-jazz', drumJazzEls, 1500);
    expect(lesson.length).toBe(8);
    expect(lesson[0].elementId).toBe('dj-kick');
    expect(lesson[1].elementId).toBe('dj-jazz-0');
  });

  it('tracks countdown, awards score/streak on matching hit, and advances to next cue', () => {
    const pianoEls = buildPhysicalElements('electric-piano', 'major');
    const coach = new GuidedCoach();
    coach.setEnabled(true, 'electric-piano', pianoEls, 1000);

    const initial = coach.update(1500);
    expect(initial.enabled).toBe(true);
    expect(initial.targetElementId).toBe('piano-0');
    expect(initial.countdownSeconds).toBeCloseTo(1.3, 1);

    // Wrong button strike keeps same target and zero score
    const missed = coach.recordStrikes(['piano-3'], 1600);
    expect(missed).toBe(false);
    expect(coach.update(1600).score).toBe(0);

    // Correct target strike awards points + streak and moves to next target ('piano-2')
    const hit = coach.recordStrikes(['piano-0'], 1700);
    expect(hit).toBe(true);

    const afterHit = coach.update(1750);
    expect(afterHit.score).toBeGreaterThan(0);
    expect(afterHit.streak).toBe(1);
    expect(afterHit.targetElementId).toBe('piano-2');
  });
});
