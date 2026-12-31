import { describe, expect, it } from 'vitest';
import { buildPhysicalElements } from '../src/ui/physicalStage';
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
});
