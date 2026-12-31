import type { GestureFrame, Point3D } from '../shared/contracts';

/**
 * Detects whether a hand is held as a flat horizontal open palm
 * (fingers open and index/pinky knuckles & tips level horizontally).
 */
export function isFlatHorizontalPalm(
  landmarks: readonly Point3D[],
  toneNorm: number
): boolean {
  if (landmarks.length < 21) return false;
  if (toneNorm < 0.58) return false;

  const indexMcp = landmarks[5];
  const pinkyMcp = landmarks[17];
  const indexTip = landmarks[8];
  const pinkyTip = landmarks[20];
  if (!indexMcp || !pinkyMcp || !indexTip || !pinkyTip) return false;

  const knuckleTilt = Math.abs(indexMcp.y - pinkyMcp.y);
  const tipTilt = Math.abs(indexTip.y - pinkyTip.y);
  return knuckleTilt <= 0.12 && tipTilt <= 0.15;
}

/**
 * Maps vertical flat-hand height (`1 - palmY`) into master volume [10..100]%.
 */
export function mapFlatHandHeightToVolumePercent(palmY: number): number {
  const heightNorm = 1 - palmY;
  const scaled = (heightNorm - 0.18) / (0.82 - 0.18);
  const clamped = Math.max(0, Math.min(1, scaled));
  return Math.round(10 + clamped * 90);
}

/**
 * Evaluates tracked hands when not inside the radial menu or hovering an instrument pad:
 * if a flat open hand is raised up or lowered down, returns the target volume percent.
 */
export function detectFlatHandVolumePercent(
  frame: GestureFrame | null,
  isOverInstrument: boolean
): number | null {
  if (!frame || !frame.isPresent || isOverInstrument) {
    return null;
  }

  const hands = [frame, ...(frame.secondaryHands ?? [])].filter(
    (h) => h.isPresent && h.landmarks.length >= 21
  );

  for (const hand of hands) {
    if (isFlatHorizontalPalm(hand.landmarks, hand.toneNorm)) {
      const palmCenter = hand.landmarks[9] ?? hand.landmarks[0];
      if (palmCenter) {
        return mapFlatHandHeightToVolumePercent(palmCenter.y);
      }
    }
  }

  return null;
}
