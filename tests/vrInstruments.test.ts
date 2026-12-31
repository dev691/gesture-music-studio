import { describe, expect, it } from 'vitest';
import {
  DOUBLE_PINCH_WINDOW_MS,
  evaluateDoublePinchActivation,
} from '../src/ui/gestureHud';
import { buildPhysicalElements } from '../src/ui/physicalStage';
import { pickRadialSliceIndex } from '../src/ui/radialMenu';
import {
  evaluateHandZoneStrike,
  findZoneAtPoint,
  type VrZoneRect,
} from '../src/ui/vrInstruments';

const ZONES: VrZoneRect[] = [
  { id: 'kick', left: 10, top: 300, right: 180, bottom: 390 },
  { id: 'jazz-piano', left: 600, top: 180, right: 780, bottom: 270 },
];

describe('vrInstruments hit detection', () => {
  it('detects when a hand enters a VR instrument pad and respects strike cooldown', () => {
    const baseHand = {
      triggerActive: false,
      pitchNorm: 0.5,
      paceNorm: 0.4,
      toneNorm: 0.6,
    };

    // Outside any zone -> no strike
    const step0 = evaluateHandZoneStrike('Right-0', 300, 200, baseHand, ZONES, undefined, 100);
    expect(step0.hoveredZoneId).toBeNull();
    expect(step0.strike).toBeNull();

    // Enters kick zone -> immediate strike
    const step1 = evaluateHandZoneStrike('Right-0', 80, 345, baseHand, ZONES, step0.nextState, 200);
    expect(step1.hoveredZoneId).toBe('kick');
    expect(step1.strike?.zoneId).toBe('kick');

    // Staying gently inside during cooldown -> does not re-trigger
    const step2 = evaluateHandZoneStrike('Right-0', 85, 347, baseHand, ZONES, step1.nextState, 260);
    expect(step2.strike).toBeNull();

    // Downward strike after cooldown -> triggers again
    const step3 = evaluateHandZoneStrike('Right-0', 85, 375, baseHand, ZONES, step2.nextState, 400);
    expect(step3.strike?.zoneId).toBe('kick');
  });

  it('triggers on rising pinch inside a zone and maps local pad Y to pitchNorm', () => {
    expect(findZoneAtPoint(650, 200, ZONES)).toBe('jazz-piano');

    const idleInside = evaluateHandZoneStrike(
      'Left-0',
      650,
      200,
      { triggerActive: false, pitchNorm: 0.2, paceNorm: 0.5, toneNorm: 0.5 },
      ZONES,
      undefined,
      100,
    );
    expect(idleInside.strike?.zoneId).toBe('jazz-piano');

    const pinchAfterCooldown = evaluateHandZoneStrike(
      'Left-0',
      650,
      198,
      { triggerActive: true, pitchNorm: 0.2, paceNorm: 0.5, toneNorm: 0.5 },
      ZONES,
      idleInside.nextState,
      350,
    );
    expect(pinchAfterCooldown.strike?.zoneId).toBe('jazz-piano');
    expect(pinchAfterCooldown.strike?.pitchNorm).toBeGreaterThan(0.75);
  });

  it('builds physical instrument layouts for every preset', () => {
    expect(buildPhysicalElements('drum-jazz', 'dorian').length).toBe(8);
    expect(buildPhysicalElements('drum-kit', 'dorian').length).toBe(6);
    expect(buildPhysicalElements('electric-piano', 'major').length).toBe(8);
    expect(buildPhysicalElements('plucked-harp', 'minor-pentatonic').length).toBe(8);
    expect(buildPhysicalElements('bass-lead', 'dorian').length).toBe(6);
    expect(buildPhysicalElements('warm-pad', 'major-pentatonic').length).toBe(6);
  });

  it('requires two deliberate pinches within the double-pinch window to activate an option tile', () => {
    const idle = { armedTileId: null, armedAtMs: 0, cooldownUntilMs: 0 };

    // Hovering without pinching never activates
    const hoverOnly = evaluateDoublePinchActivation('tile-preset', false, idle, 100);
    expect(hoverOnly.activated).toBe(false);
    expect(hoverOnly.progress).toBe(0);

    // First pinch arms the tile (50% progress) without toggling it
    const firstPinch = evaluateDoublePinchActivation('tile-preset', true, hoverOnly.nextState, 200);
    expect(firstPinch.activated).toBe(false);
    expect(firstPinch.progress).toBe(0.5);

    // Second pinch within window activates the tile cleanly
    const secondPinch = evaluateDoublePinchActivation(
      'tile-preset',
      true,
      firstPinch.nextState,
      200 + DOUBLE_PINCH_WINDOW_MS - 200,
    );
    expect(secondPinch.activated).toBe(true);
    expect(secondPinch.progress).toBe(1);

    // Expired arm window does not trigger on a single late pinch
    const lateArmed = evaluateDoublePinchActivation('tile-preset', true, idle, 200);
    const lateSecond = evaluateDoublePinchActivation(
      'tile-preset',
      true,
      lateArmed.nextState,
      200 + DOUBLE_PINCH_WINDOW_MS + 100,
    );
    expect(lateSecond.activated).toBe(false);
    expect(lateSecond.progress).toBe(0.5);
  });

  it('maps radial wheel coordinates cleanly to center hub or clockwise slices', () => {
    expect(pickRadialSliceIndex(0, 0, 8, 42, 220)).toBe('center');
    expect(pickRadialSliceIndex(0, -120, 8, 42, 220)).toBe(0); // 12 o'clock
    expect(pickRadialSliceIndex(120, 0, 8, 42, 220)).toBe(2); // 3 o'clock
    expect(pickRadialSliceIndex(0, 120, 8, 42, 220)).toBe(4); // 6 o'clock
    expect(pickRadialSliceIndex(-120, 0, 8, 42, 220)).toBe(6); // 9 o'clock
    expect(pickRadialSliceIndex(300, 0, 8, 42, 220)).toBeNull(); // outside wheel
  });
});
