import { describe, expect, it } from 'vitest';
import {
  DOUBLE_CLAP_COOLDOWN_MS,
  DOUBLE_CLAP_WINDOW_MS,
  evaluateDoubleClap,
} from '../src/ui/clapDetector';

describe('DoubleClapDetector', () => {
  it('triggers only on two distinct hand claps within the double-clap window', () => {
    const init = { inContact: false, firstClapAtMs: 0, cooldownUntilMs: 0 };

    // Hands apart -> idle
    const apart = evaluateDoubleClap(0.5, init, 100);
    expect(apart.clappedTwice).toBe(false);

    // Clap #1 (palms meet <= 0.16) -> arms double clap
    const clap1 = evaluateDoubleClap(0.1, apart.nextState, 200);
    expect(clap1.clappedTwice).toBe(false);
    expect(clap1.firstClapArmed).toBe(true);

    // Holding hands together does not double-trigger
    const held = evaluateDoubleClap(0.09, clap1.nextState, 280);
    expect(held.clappedTwice).toBe(false);

    // Hands separate (>= 0.24)
    const release1 = evaluateDoubleClap(0.32, held.nextState, 360);
    expect(release1.clappedTwice).toBe(false);
    expect(release1.firstClapArmed).toBe(true);

    // Clap #2 within window -> triggers radial menu!
    const clap2 = evaluateDoubleClap(0.11, release1.nextState, 520);
    expect(clap2.clappedTwice).toBe(true);

    // During cooldown -> ignored
    const cooled = evaluateDoubleClap(0.1, clap2.nextState, 520 + DOUBLE_CLAP_COOLDOWN_MS - 100);
    expect(cooled.clappedTwice).toBe(false);
  });

  it('expires the first clap if second clap is too late', () => {
    const init = { inContact: false, firstClapAtMs: 0, cooldownUntilMs: 0 };
    const clap1 = evaluateDoubleClap(0.1, init, 100);
    const release1 = evaluateDoubleClap(0.35, clap1.nextState, 200);
    const lateClap2 = evaluateDoubleClap(
      0.1,
      release1.nextState,
      100 + DOUBLE_CLAP_WINDOW_MS + 100,
    );
    expect(lateClap2.clappedTwice).toBe(false);
    expect(lateClap2.firstClapArmed).toBe(true);
  });
});
