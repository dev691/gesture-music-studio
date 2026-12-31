import { describe, expect, it } from 'vitest';
import {
  CLAP_TRANSITION_COOLDOWN_MS,
  DOUBLE_CLAP_WINDOW_MS,
  evaluateClapModeToggle,
} from '../src/ui/clapDetector';

describe('ClapMenuDetector', () => {
  it('opens menu on Double Clap (2x) and closes menu on Single Clap (1x)', () => {
    const init = { inContact: false, firstClapAtMs: 0, cooldownUntilMs: 0 };

    // Hands apart -> menu remains closed
    const apart = evaluateClapModeToggle(0.5, false, init, 100);
    expect(apart.toggled).toBe(false);
    expect(apart.nextMenuOpen).toBe(false);

    // Clap #1 -> arms double-clap, menu still closed
    const clap1 = evaluateClapModeToggle(0.1, false, apart.nextState, 200);
    expect(clap1.toggled).toBe(false);
    expect(clap1.firstClapArmed).toBe(true);
    expect(clap1.nextMenuOpen).toBe(false);

    // Separate hands
    const sep1 = evaluateClapModeToggle(0.35, false, clap1.nextState, 350);
    expect(sep1.firstClapArmed).toBe(true);

    // Clap #2 within window -> opens Radial Menu!
    const clap2 = evaluateClapModeToggle(0.11, false, sep1.nextState, 500);
    expect(clap2.toggled).toBe(true);
    expect(clap2.nextMenuOpen).toBe(true);

    // Separate after cooldown -> ready inside Menu Mode
    const afterCooldown = evaluateClapModeToggle(
      0.4,
      true,
      clap2.nextState,
      500 + CLAP_TRANSITION_COOLDOWN_MS + 50,
    );
    expect(afterCooldown.toggled).toBe(false);
    expect(afterCooldown.nextMenuOpen).toBe(true);

    // Single Clap while Menu is open -> immediately closes menu & resumes instruments!
    const singleClapClose = evaluateClapModeToggle(
      0.1,
      true,
      afterCooldown.nextState,
      500 + CLAP_TRANSITION_COOLDOWN_MS + 180,
    );
    expect(singleClapClose.toggled).toBe(true);
    expect(singleClapClose.nextMenuOpen).toBe(false);
  });

  it('does not open menu if second clap happens after double-clap window', () => {
    const init = { inContact: false, firstClapAtMs: 0, cooldownUntilMs: 0 };
    const clap1 = evaluateClapModeToggle(0.1, false, init, 100);
    const sep1 = evaluateClapModeToggle(0.35, false, clap1.nextState, 200);
    const lateClap2 = evaluateClapModeToggle(
      0.1,
      false,
      sep1.nextState,
      100 + DOUBLE_CLAP_WINDOW_MS + 100,
    );
    expect(lateClap2.toggled).toBe(false);
    expect(lateClap2.nextMenuOpen).toBe(false);
    expect(lateClap2.firstClapArmed).toBe(true);
  });
});
