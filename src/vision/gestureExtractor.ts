import type { GestureFrame, Handedness, Point3D } from '../shared/contracts';
import { clamp, smoothLandmarks, smoothScalar } from './smoothing';

export const EXPECTED_LANDMARK_COUNT = 21;

export const PINCH_ENTER_THRESHOLD = 0.34;
export const PINCH_EXIT_THRESHOLD = 0.44;

const MIN_HAND_SCALE = 1e-4;
const PITCH_MIN_HEIGHT = 0.15;
const PITCH_MAX_HEIGHT = 0.85;
const MAX_WRIST_SPEED = 1.5;
const OPENNESS_MIN_RATIO = 0.45;
const OPENNESS_MAX_RATIO = 1.35;

const LANDMARK_EMA_ALPHA = 0.52;
const PACE_EMA_ALPHA = 0.25;
const TONE_EMA_ALPHA = 0.4;

const PALM_ANCHOR_INDICES = [0, 5, 9, 13, 17] as const;

const FINGER_TIPS: ReadonlyArray<{
  fingerIndex: 1 | 2 | 3 | 4;
  landmarkIndex: number;
}> = [
  { fingerIndex: 1, landmarkIndex: 8 },
  { fingerIndex: 2, landmarkIndex: 12 },
  { fingerIndex: 3, landmarkIndex: 16 },
  { fingerIndex: 4, landmarkIndex: 20 },
];

/**
 * Standard 21-landmark MediaPipe hand skeleton edge pairs for canvas overlays.
 */
export const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  // Thumb
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  // Index
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  // Middle & palm bridge
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  // Ring & palm bridge
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  // Pinky & palm base
  [13, 17],
  [0, 17],
  [17, 18],
  [18, 19],
  [19, 20],
];

/**
 * Temporal state carried between frames for EMA smoothing, velocity, and pinch hysteresis.
 */
export interface ExtractorState {
  smoothedLandmarks?: Point3D[];
  prevWrist?: Point3D;
  lastTimestampMs?: number;
  triggerActive: boolean;
  activeFingerIndex: 0 | 1 | 2 | 3 | 4;
  paceNorm: number;
  toneNorm?: number;
}

export interface ExtractionResult {
  frame: GestureFrame;
  nextState: ExtractorState;
}

/**
 * Create a clean initial temporal state for `extractGestureFeatures`.
 */
export function createInitialExtractorState(): ExtractorState {
  return {
    triggerActive: false,
    activeFingerIndex: 0,
    paceNorm: 0,
  };
}

/**
 * Build an idle `GestureFrame` for frames where no hand is detected.
 */
export function createEmptyGestureFrame(timestampMs = 0): GestureFrame {
  return {
    isPresent: false,
    handedness: 'Unknown',
    landmarks: [],
    triggerActive: false,
    pinchRatio: 1,
    activeFingerIndex: 0,
    pitchNorm: 0,
    paceNorm: 0,
    toneNorm: 0,
    timestampMs,
  };
}

function distance2D(a: Point3D, b: Point3D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function computePalmCenter(landmarks: readonly Point3D[]): Point3D {
  let x = 0;
  let y = 0;
  let z = 0;
  for (const idx of PALM_ANCHOR_INDICES) {
    const pt = landmarks[idx];
    x += pt.x;
    y += pt.y;
    z += pt.z;
  }
  const count = PALM_ANCHOR_INDICES.length;
  return { x: x / count, y: y / count, z: z / count };
}

/**
 * Extract smoothed, scale-invariant musical control features from 21 hand landmarks.
 */
export function extractGestureFeatures(
  landmarks: readonly Point3D[],
  prevState?: ExtractorState,
  timestampMs = 0,
  handedness: Handedness = 'Unknown'
): ExtractionResult {
  if (landmarks.length < EXPECTED_LANDMARK_COUNT) {
    return {
      frame: createEmptyGestureFrame(timestampMs),
      nextState: createInitialExtractorState(),
    };
  }

  const dtMs =
    prevState?.lastTimestampMs !== undefined
      ? timestampMs - prevState.lastTimestampMs
      : undefined;

  const smoothed = smoothLandmarks(
    prevState?.smoothedLandmarks,
    landmarks,
    LANDMARK_EMA_ALPHA,
    dtMs
  );

  const wrist = smoothed[0];
  const thumbTip = smoothed[4];
  const indexMcp = smoothed[5];
  const middleMcp = smoothed[9];

  // Hand scale (#0 -> #9) normalizes distances across camera FOV and hand-to-lens distance.
  const handScale = Math.max(MIN_HAND_SCALE, distance2D(wrist, middleMcp));

  // Pinch detection against index (#8), middle (#12), ring (#16), pinky (#20) with hysteresis.
  let closestFinger: 1 | 2 | 3 | 4 = 1;
  let minPinchRatio = Number.POSITIVE_INFINITY;
  let prevFingerRatio: number | undefined;

  for (const { fingerIndex, landmarkIndex } of FINGER_TIPS) {
    const ratio = distance2D(thumbTip, smoothed[landmarkIndex]) / handScale;
    if (ratio < minPinchRatio) {
      minPinchRatio = ratio;
      closestFinger = fingerIndex;
    }
    if (prevState?.activeFingerIndex === fingerIndex) {
      prevFingerRatio = ratio;
    }
  }

  let triggerActive = false;
  let activeFingerIndex: 0 | 1 | 2 | 3 | 4 = 0;

  if (!prevState?.triggerActive) {
    if (minPinchRatio <= PINCH_ENTER_THRESHOLD) {
      triggerActive = true;
      activeFingerIndex = closestFinger;
    }
  } else if (minPinchRatio < PINCH_EXIT_THRESHOLD) {
    triggerActive = true;
    if (minPinchRatio <= PINCH_ENTER_THRESHOLD) {
      activeFingerIndex = closestFinger;
    } else if (
      prevFingerRatio !== undefined &&
      prevFingerRatio < PINCH_EXIT_THRESHOLD &&
      prevState.activeFingerIndex !== 0
    ) {
      activeFingerIndex = prevState.activeFingerIndex;
    } else {
      activeFingerIndex = closestFinger;
    }
  }

  // Pitch: inverted vertical height of index MCP (#5) mapped from [0.15..0.85] -> [0..1].
  const rawHeight = 1 - indexMcp.y;
  const pitchNorm = clamp(
    (rawHeight - PITCH_MIN_HEIGHT) / (PITCH_MAX_HEIGHT - PITCH_MIN_HEIGHT),
    0,
    1
  );

  // Pace: smoothed wrist movement speed in normalized image units/sec -> [0..1].
  let paceNorm = prevState?.paceNorm ?? 0;
  if (prevState?.prevWrist && dtMs !== undefined && dtMs > 0) {
    const speedUnitsPerSec = distance2D(wrist, prevState.prevWrist) / (dtMs / 1000);
    const rawPace = clamp(speedUnitsPerSec / MAX_WRIST_SPEED, 0, 1);
    paceNorm = clamp(smoothScalar(prevState.paceNorm, rawPace, PACE_EMA_ALPHA, dtMs), 0, 1);
  } else if (!prevState?.prevWrist) {
    paceNorm = 0;
  }

  // Tone: palm openness (mean fingertip distance from palm center / handScale) -> [0..1].
  const palmCenter = computePalmCenter(smoothed);
  let totalTipDist = 0;
  for (const { landmarkIndex } of FINGER_TIPS) {
    totalTipDist += distance2D(palmCenter, smoothed[landmarkIndex]);
  }
  const avgOpennessRatio = totalTipDist / FINGER_TIPS.length / handScale;
  const rawTone = clamp(
    (avgOpennessRatio - OPENNESS_MIN_RATIO) / (OPENNESS_MAX_RATIO - OPENNESS_MIN_RATIO),
    0,
    1
  );
  const toneNorm = clamp(smoothScalar(prevState?.toneNorm, rawTone, TONE_EMA_ALPHA, dtMs), 0, 1);

  const frame: GestureFrame = {
    isPresent: true,
    handedness,
    landmarks: smoothed,
    triggerActive,
    pinchRatio: minPinchRatio,
    activeFingerIndex,
    pitchNorm,
    paceNorm,
    toneNorm,
    timestampMs,
  };

  const nextState: ExtractorState = {
    smoothedLandmarks: smoothed,
    prevWrist: { x: wrist.x, y: wrist.y, z: wrist.z },
    lastTimestampMs: timestampMs,
    triggerActive,
    activeFingerIndex,
    paceNorm,
    toneNorm,
  };

  return { frame, nextState };
}
