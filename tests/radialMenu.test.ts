import { describe, expect, it } from 'vitest';
import type { Point3D } from '../src/shared/contracts';
import { detectFingerTapEdge, pickRadialSliceIndex } from '../src/ui/radialMenu';

function makeLandmarks(tipY: number, pipY: number): Point3D[] {
  const pts: Point3D[] = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  pts[6] = { x: 0.5, y: pipY, z: 0 };
  pts[8] = { x: 0.5, y: tipY, z: 0 };
  return pts;
}

describe('RadialMenu double-tap guard', () => {
  it('never triggers on stationary hover, requires rising-edge finger taps', () => {
    const extended = makeLandmarks(0.3, 0.42);
    const hovered = detectFingerTapEdge(extended, 0.3, false);
    expect(hovered.isDown).toBe(false);
    expect(hovered.edgeDown).toBe(false);

    // Tapping downward triggers rising edge once until released back up
    const tapped = makeLandmarks(0.45, 0.42);
    const edge1 = detectFingerTapEdge(tapped, 0.3, false);
    expect(edge1.isDown).toBe(true);
    expect(edge1.edgeDown).toBe(true);

    const held = detectFingerTapEdge(tapped, 0.45, true);
    expect(held.isDown).toBe(true);
    expect(held.edgeDown).toBe(false);
  });

  it('picks top slice at 12 oclock for 12 slices and center inside hub', () => {
    expect(pickRadialSliceIndex(0, -100, 12)).toBe(0);
    expect(pickRadialSliceIndex(10, 10, 12)).toBe('center');
  });
});
