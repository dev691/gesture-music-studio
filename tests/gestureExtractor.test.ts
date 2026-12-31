import { describe, expect, it } from 'vitest';
import type { Point3D } from '../src/shared/contracts';
import {
  HAND_CONNECTIONS,
  PINCH_ENTER_THRESHOLD,
  PINCH_EXIT_THRESHOLD,
  createInitialExtractorState,
  extractGestureFeatures,
  type ExtractorState,
} from '../src/vision/gestureExtractor';
import {
  computeAdaptiveAlpha,
  smoothLandmarks,
  smoothScalar,
} from '../src/vision/smoothing';

interface SyntheticHandOptions {
  wrist?: Point3D;
  scale?: number;
  openness?: number;
  pinchFinger?: 1 | 2 | 3 | 4;
  pinchRatio?: number;
}

/**
 * Construct a geometrically consistent 21-landmark hand for deterministic unit testing.
 * By default, wrist is at (0.5, 0.7), scale (#0 -> #9) is 0.20, and index MCP (#5) is at y = 0.50.
 */
function createSyntheticHand(options: SyntheticHandOptions = {}): Point3D[] {
  const wrist = options.wrist ?? { x: 0.5, y: 0.7, z: 0 };
  const scale = options.scale ?? 0.2;
  const openness = options.openness ?? 1.2;
  const pinchFinger = options.pinchFinger;
  const pinchRatio = options.pinchRatio ?? 0.2;

  const pt = (dx: number, dy: number): Point3D => ({
    x: wrist.x + dx * scale,
    y: wrist.y + dy * scale,
    z: 0,
  });

  // Palm anchors (#0, #5, #9, #13, #17): middle MCP #9 is at distance `1.0 * scale` above wrist.
  const landmarks: Point3D[] = Array.from({ length: 21 }, () => ({ ...wrist }));

  landmarks[0] = pt(0, 0);
  // Thumb chain (#1..#4)
  landmarks[1] = pt(-0.25, -0.2);
  landmarks[2] = pt(-0.42, -0.45);
  landmarks[3] = pt(-0.5, -0.7);
  landmarks[4] = pt(-0.55, -0.95);

  // Index (#5..#8) — #5 at dy = -1.0 so wrist.y - scale = indexMcp.y
  landmarks[5] = pt(-0.24, -1.0);
  landmarks[6] = pt(-0.26, -1.0 - 0.35 * openness);
  landmarks[7] = pt(-0.27, -1.0 - 0.65 * openness);
  landmarks[8] = pt(-0.28, -0.6 - 0.95 * openness);

  // Middle (#9..#12)
  landmarks[9] = pt(0, -1.0);
  landmarks[10] = pt(0, -1.0 - 0.4 * openness);
  landmarks[11] = pt(0, -1.0 - 0.75 * openness);
  landmarks[12] = pt(0, -0.6 - 1.05 * openness);

  // Ring (#13..#16)
  landmarks[13] = pt(0.22, -0.95);
  landmarks[14] = pt(0.24, -0.95 - 0.35 * openness);
  landmarks[15] = pt(0.25, -0.95 - 0.65 * openness);
  landmarks[16] = pt(0.26, -0.6 - 0.92 * openness);

  // Pinky (#17..#20)
  landmarks[17] = pt(0.42, -0.85);
  landmarks[18] = pt(0.45, -0.85 - 0.3 * openness);
  landmarks[19] = pt(0.47, -0.85 - 0.55 * openness);
  landmarks[20] = pt(0.48, -0.6 - 0.8 * openness);

  // Position the selected fingertip at `pinchRatio * scale` away from thumb tip (#4).
  if (pinchFinger !== undefined) {
    const tipIndexMap: Record<1 | 2 | 3 | 4, number> = {
      1: 8,
      2: 12,
      3: 16,
      4: 20,
    };
    const targetIdx = tipIndexMap[pinchFinger];
    const thumb = landmarks[4];
    landmarks[targetIdx] = {
      x: thumb.x + pinchRatio * scale,
      y: thumb.y,
      z: 0,
    };
  }

  return landmarks;
}

describe('smoothing utilities', () => {
  it('produces frame-rate-independent step response across 30fps and 60fps', () => {
    const baseAlpha = 0.45;
    const dt60 = 1000 / 60;
    const dt30 = 1000 / 30;

    // Two 60fps steps should match one 30fps step.
    const step1 = smoothScalar(0, 1, baseAlpha, dt60);
    const step2 = smoothScalar(step1, 1, baseAlpha, dt60);
    const single30 = smoothScalar(0, 1, baseAlpha, dt30);

    expect(step2).toBeCloseTo(single30, 6);
    expect(computeAdaptiveAlpha(baseAlpha, dt60)).toBeCloseTo(baseAlpha, 6);
  });

  it('smooths 21 landmarks without mutating input arrays', () => {
    const prev = createSyntheticHand({ wrist: { x: 0.2, y: 0.5, z: 0 } });
    const next = createSyntheticHand({ wrist: { x: 0.6, y: 0.5, z: 0 } });
    const prevSnapshot = structuredClone(prev);

    const smoothed = smoothLandmarks(prev, next, 0.5, 1000 / 60);

    expect(smoothed).toHaveLength(21);
    expect(smoothed[0].x).toBeCloseTo(0.4, 5);
    expect(prev).toEqual(prevSnapshot);
  });
});

describe('HAND_CONNECTIONS', () => {
  it('defines 21 valid skeleton edges within landmark indices 0..20', () => {
    expect(HAND_CONNECTIONS).toHaveLength(21);
    for (const [a, b] of HAND_CONNECTIONS) {
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThan(21);
      expect(b).toBeGreaterThanOrEqual(0);
      expect(b).toBeLessThan(21);
      expect(a).not.toBe(b);
    }
  });
});

describe('extractGestureFeatures', () => {
  it('returns an empty idle frame when fewer than 21 landmarks are supplied', () => {
    const { frame, nextState } = extractGestureFeatures([], undefined, 100);
    expect(frame.isPresent).toBe(false);
    expect(frame.triggerActive).toBe(false);
    expect(frame.activeFingerIndex).toBe(0);
    expect(frame.landmarks).toHaveLength(0);
    expect(nextState.triggerActive).toBe(false);
  });

  it('applies pinch trigger hysteresis cleanly across enter (<=0.34) and exit (>=0.44)', () => {
    const openHand = createSyntheticHand({ pinchFinger: 1, pinchRatio: 0.65 });
    const midBandHand = createSyntheticHand({ pinchFinger: 1, pinchRatio: 0.39 });
    const enterHand = createSyntheticHand({ pinchFinger: 1, pinchRatio: 0.30 });
    const exitHand = createSyntheticHand({ pinchFinger: 1, pinchRatio: 0.50 });

    // Helper to step N frames so EMA settles to the target pose.
    const settle = (
      hand: Point3D[],
      initialState: ExtractorState | undefined,
      startTs: number,
      steps = 12
    ) => {
      let state = initialState;
      let ts = startTs;
      let result = extractGestureFeatures(hand, state, ts);
      for (let i = 1; i < steps; i++) {
        ts += 20;
        state = result.nextState;
        result = extractGestureFeatures(hand, state, ts);
      }
      return { result, lastTs: ts };
    };

    // 1. Start open -> inactive
    const s1 = settle(openHand, createInitialExtractorState(), 0, 1);
    expect(s1.result.frame.triggerActive).toBe(false);
    expect(s1.result.frame.activeFingerIndex).toBe(0);

    // 2. Move into hysteresis band (0.39) from inactive -> must stay inactive
    const s2 = settle(midBandHand, s1.result.nextState, s1.lastTs + 20);
    expect(s2.result.frame.pinchRatio).toBeGreaterThan(PINCH_ENTER_THRESHOLD);
    expect(s2.result.frame.pinchRatio).toBeLessThan(PINCH_EXIT_THRESHOLD);
    expect(s2.result.frame.triggerActive).toBe(false);

    // 3. Tighten pinch <= 0.34 -> must activate trigger
    const s3 = settle(enterHand, s2.result.nextState, s2.lastTs + 20);
    expect(s3.result.frame.pinchRatio).toBeLessThanOrEqual(PINCH_ENTER_THRESHOLD);
    expect(s3.result.frame.triggerActive).toBe(true);
    expect(s3.result.frame.activeFingerIndex).toBe(1);

    // 4. Relax back into hysteresis band (0.39) -> must stay active
    const s4 = settle(midBandHand, s3.result.nextState, s3.lastTs + 20);
    expect(s4.result.frame.pinchRatio).toBeGreaterThan(PINCH_ENTER_THRESHOLD);
    expect(s4.result.frame.pinchRatio).toBeLessThan(PINCH_EXIT_THRESHOLD);
    expect(s4.result.frame.triggerActive).toBe(true);
    expect(s4.result.frame.activeFingerIndex).toBe(1);

    // 5. Open beyond >= 0.44 -> must deactivate trigger
    const s5 = settle(exitHand, s4.result.nextState, s4.lastTs + 20);
    expect(s5.result.frame.pinchRatio).toBeGreaterThanOrEqual(PINCH_EXIT_THRESHOLD);
    expect(s5.result.frame.triggerActive).toBe(false);
    expect(s5.result.frame.activeFingerIndex).toBe(0);

    // 6. Re-enter hysteresis band (0.39) from inactive -> must remain inactive
    const s6 = settle(midBandHand, s5.result.nextState, s5.lastTs + 20);
    expect(s6.result.frame.triggerActive).toBe(false);
  });

  it('selects activeFingerIndex 1..4 for index, middle, ring, and pinky pinches', () => {
    for (const finger of [1, 2, 3, 4] as const) {
      const hand = createSyntheticHand({ pinchFinger: finger, pinchRatio: 0.2 });
      const { frame } = extractGestureFeatures(hand, undefined, 0, 'Right');
      expect(frame.triggerActive).toBe(true);
      expect(frame.activeFingerIndex).toBe(finger);
      expect(frame.handedness).toBe('Right');
    }
  });

  it('is scale-invariant across small (far) and large (close) hand sizes', () => {
    const smallHand = createSyntheticHand({
      wrist: { x: 0.3, y: 0.65, z: 0 },
      scale: 0.08,
      openness: 1.0,
      pinchFinger: 2,
      pinchRatio: 0.28,
    });
    const largeHand = createSyntheticHand({
      wrist: { x: 0.7, y: 0.75, z: 0 },
      scale: 0.35,
      openness: 1.0,
      pinchFinger: 2,
      pinchRatio: 0.28,
    });

    const smallRes = extractGestureFeatures(smallHand, undefined, 0);
    const largeRes = extractGestureFeatures(largeHand, undefined, 0);

    expect(smallRes.frame.pinchRatio).toBeCloseTo(largeRes.frame.pinchRatio, 5);
    expect(smallRes.frame.triggerActive).toBe(true);
    expect(largeRes.frame.triggerActive).toBe(true);
    expect(smallRes.frame.activeFingerIndex).toBe(2);
    expect(largeRes.frame.activeFingerIndex).toBe(2);
    expect(smallRes.frame.toneNorm).toBeCloseTo(largeRes.frame.toneNorm, 5);
  });

  it('maps vertical index-MCP position inversely to clamped pitchNorm [0..1]', () => {
    // scale = 0.2 => indexMcp.y = wrist.y - 0.2
    const topHand = createSyntheticHand({ wrist: { x: 0.5, y: 0.35, z: 0 }, scale: 0.2 }); // indexMcp.y = 0.15 -> 1.0
    const midHand = createSyntheticHand({ wrist: { x: 0.5, y: 0.70, z: 0 }, scale: 0.2 }); // indexMcp.y = 0.50 -> 0.5
    const lowHand = createSyntheticHand({ wrist: { x: 0.5, y: 1.05, z: 0 }, scale: 0.2 }); // indexMcp.y = 0.85 -> 0.0
    const clampedHigh = createSyntheticHand({ wrist: { x: 0.5, y: 0.20, z: 0 }, scale: 0.2 }); // indexMcp.y = 0.00 -> 1.0
    const clampedLow = createSyntheticHand({ wrist: { x: 0.5, y: 1.20, z: 0 }, scale: 0.2 }); // indexMcp.y = 1.00 -> 0.0

    expect(extractGestureFeatures(topHand).frame.pitchNorm).toBeCloseTo(1, 5);
    expect(extractGestureFeatures(midHand).frame.pitchNorm).toBeCloseTo(0.5, 5);
    expect(extractGestureFeatures(lowHand).frame.pitchNorm).toBeCloseTo(0, 5);
    expect(extractGestureFeatures(clampedHigh).frame.pitchNorm).toBe(1);
    expect(extractGestureFeatures(clampedLow).frame.pitchNorm).toBe(0);
  });

  it('increases paceNorm monotonically with wrist speed and clamps to [0..1]', () => {
    const startHand = createSyntheticHand({ wrist: { x: 0.2, y: 0.7, z: 0 } });
    const stationary = extractGestureFeatures(startHand, undefined, 0);
    expect(stationary.frame.paceNorm).toBe(0);

    // Still on second frame -> pace remains 0
    const stillNext = extractGestureFeatures(startHand, stationary.nextState, 100);
    expect(stillNext.frame.paceNorm).toBe(0);

    // Slow movement (0.04 units in 100ms = 0.4 units/s)
    const slowHand = createSyntheticHand({ wrist: { x: 0.24, y: 0.7, z: 0 } });
    const slowRes = extractGestureFeatures(slowHand, stationary.nextState, 100);

    // Fast movement (0.40 units in 100ms = 4.0 units/s)
    const fastHand = createSyntheticHand({ wrist: { x: 0.6, y: 0.7, z: 0 } });
    const fastRes = extractGestureFeatures(fastHand, stationary.nextState, 100);

    expect(slowRes.frame.paceNorm).toBeGreaterThan(0);
    expect(fastRes.frame.paceNorm).toBeGreaterThan(slowRes.frame.paceNorm);
    expect(fastRes.frame.paceNorm).toBeLessThanOrEqual(1);
  });

  it('maps palm openness to toneNorm [0..1] (closed fist < open hand)', () => {
    const closedHand = createSyntheticHand({ openness: 0.05 });
    const neutralHand = createSyntheticHand({ openness: 0.75 });
    const wideOpenHand = createSyntheticHand({ openness: 1.5 });

    const closedTone = extractGestureFeatures(closedHand).frame.toneNorm;
    const neutralTone = extractGestureFeatures(neutralHand).frame.toneNorm;
    const openTone = extractGestureFeatures(wideOpenHand).frame.toneNorm;

    expect(closedTone).toBeGreaterThanOrEqual(0);
    expect(closedTone).toBeLessThan(0.3);
    expect(neutralTone).toBeGreaterThan(closedTone);
    expect(openTone).toBeGreaterThan(neutralTone);
    expect(openTone).toBeLessThanOrEqual(1);
    expect(openTone).toBeGreaterThan(0.8);
  });
});
