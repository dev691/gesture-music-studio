import { describe, expect, it } from 'vitest';
import type { Point3D } from '../src/shared/contracts';
import {
  isFlatHorizontalPalm,
  mapFlatHandHeightToVolumePercent,
} from '../src/ui/volumeGesture';

function makeFlatHand(yLevel: number): Point3D[] {
  const pts: Point3D[] = Array.from({ length: 21 }, () => ({
    x: 0.5,
    y: yLevel,
    z: 0,
  }));
  pts[0] = { x: 0.5, y: yLevel + 0.1, z: 0 };
  pts[5] = { x: 0.44, y: yLevel, z: 0 };
  pts[9] = { x: 0.5, y: yLevel, z: 0 };
  pts[17] = { x: 0.56, y: yLevel + 0.02, z: 0 };
  pts[8] = { x: 0.42, y: yLevel - 0.04, z: 0 };
  pts[20] = { x: 0.58, y: yLevel - 0.03, z: 0 };
  return pts;
}

describe('volumeGesture', () => {
  it('recognizes a flat horizontal open palm and rejects tilted or closed hands', () => {
    const flat = makeFlatHand(0.5);
    expect(isFlatHorizontalPalm(flat, 0.75)).toBe(true);
    expect(isFlatHorizontalPalm(flat, 0.3)).toBe(false);

    const tilted = makeFlatHand(0.5);
    tilted[20] = { x: 0.58, y: 0.85, z: 0 };
    expect(isFlatHorizontalPalm(tilted, 0.8)).toBe(false);
  });

  it('maps raised hand height to higher volume and lowered hand height to lower volume', () => {
    const lowVol = mapFlatHandHeightToVolumePercent(0.8);
    const midVol = mapFlatHandHeightToVolumePercent(0.5);
    const highVol = mapFlatHandHeightToVolumePercent(0.2);

    expect(lowVol).toBeLessThan(midVol);
    expect(midVol).toBeLessThan(highVol);
    expect(lowVol).toBeGreaterThanOrEqual(10);
    expect(highVol).toBeLessThanOrEqual(100);
  });
});
