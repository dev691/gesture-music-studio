import { describe, expect, it } from 'vitest';
import {
  evaluateSnapRatio,
  SNAP_ARM_WINDOW_MS,
  SNAP_COOLDOWN_MS,
} from '../src/ui/snapDetector';

describe('SnapGestureDetector', () => {
  it('triggers on thumb+middle close followed rapidly by flick open, with cooldown', () => {
    const init = { armedAtMs: 0, cooldownUntilMs: 0 };

    // Open hand does not snap
    const open = evaluateSnapRatio(0.9, init, 100);
    expect(open.snapped).toBe(false);

    // Thumb + middle press together (arms snap)
    const pressed = evaluateSnapRatio(0.32, open.nextState, 200);
    expect(pressed.snapped).toBe(false);

    // Rapid release within arm window -> snaps!
    const released = evaluateSnapRatio(0.75, pressed.nextState, 290);
    expect(released.snapped).toBe(true);

    // Immediate re-press during cooldown does not re-trigger
    const duringCooldown = evaluateSnapRatio(0.3, released.nextState, 350);
    expect(duringCooldown.snapped).toBe(false);
    const afterCooldownOpen = evaluateSnapRatio(
      0.8,
      duringCooldown.nextState,
      290 + SNAP_COOLDOWN_MS + 10,
    );
    expect(afterCooldownOpen.snapped).toBe(false);
  });

  it('does not trigger when release happens after the arm window expires', () => {
    const init = { armedAtMs: 0, cooldownUntilMs: 0 };
    const pressed = evaluateSnapRatio(0.3, init, 100);
    const lateRelease = evaluateSnapRatio(0.75, pressed.nextState, 100 + SNAP_ARM_WINDOW_MS + 50);
    expect(lateRelease.snapped).toBe(false);
  });
});
