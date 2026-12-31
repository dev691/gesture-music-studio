import type { GestureFrame, Point3D } from '../shared/contracts';

export interface SnapHandState {
  armedAtMs: number;
  cooldownUntilMs: number;
}

export const SNAP_CLOSE_RATIO = 0.42;
export const SNAP_RELEASE_RATIO = 0.62;
export const SNAP_ARM_WINDOW_MS = 380;
export const SNAP_COOLDOWN_MS = 850;

function distance2D(a: Point3D, b: Point3D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Computes normalized distance between thumb tip (#4) and middle fingertip (#12)
 * relative to hand scale (wrist #0 to middle MCP #9).
 */
export function computeThumbMiddleRatio(landmarks: readonly Point3D[]): number | null {
  if (landmarks.length < 21) return null;
  const wrist = landmarks[0];
  const middleMcp = landmarks[9];
  const thumbTip = landmarks[4];
  const middleTip = landmarks[12];
  if (!wrist || !middleMcp || !thumbTip || !middleTip) return null;

  const handScale = distance2D(wrist, middleMcp);
  if (handScale < 0.01) return null;

  return distance2D(thumbTip, middleTip) / handScale;
}

/**
 * Pure snap-gesture state machine:
 * detects thumb+middle contact (`<= 0.42`) followed within `380ms`
 * by a rapid flick open (`>= 0.62`) to emit a single `snapped` impulse.
 */
export function evaluateSnapRatio(
  ratio: number | null,
  prevState: SnapHandState | undefined,
  nowMs: number,
): { snapped: boolean; nextState: SnapHandState } {
  const state: SnapHandState = prevState ?? {
    armedAtMs: 0,
    cooldownUntilMs: 0,
  };

  if (ratio === null || nowMs < state.cooldownUntilMs) {
    return {
      snapped: false,
      nextState: { ...state, armedAtMs: 0 },
    };
  }

  if (ratio <= SNAP_CLOSE_RATIO) {
    return {
      snapped: false,
      nextState: { ...state, armedAtMs: nowMs },
    };
  }

  const isArmed = state.armedAtMs > 0 && nowMs - state.armedAtMs <= SNAP_ARM_WINDOW_MS;
  if (isArmed && ratio >= SNAP_RELEASE_RATIO) {
    return {
      snapped: true,
      nextState: {
        armedAtMs: 0,
        cooldownUntilMs: nowMs + SNAP_COOLDOWN_MS,
      },
    };
  }

  return {
    snapped: false,
    nextState: isArmed ? state : { ...state, armedAtMs: 0 },
  };
}

/**
 * Tracks both hands and fires when either hand performs a finger snap.
 */
export class SnapGestureDetector {
  private states = new Map<string, SnapHandState>();

  public reset(): void {
    this.states.clear();
  }

  public update(frame: GestureFrame | null, nowMs = performance.now()): boolean {
    if (!frame || !frame.isPresent) {
      this.states.clear();
      return false;
    }

    const hands = [frame, ...(frame.secondaryHands ?? [])].filter(
      (h) => h.isPresent && h.landmarks.length >= 21,
    );

    let anySnapped = false;
    const activeKeys = new Set<string>();

    hands.forEach((hand, idx) => {
      const key = hand.handedness !== 'Unknown' ? `${hand.handedness}-${idx}` : `hand-${idx}`;
      activeKeys.add(key);

      const ratio = computeThumbMiddleRatio(hand.landmarks);
      const { snapped, nextState } = evaluateSnapRatio(
        ratio,
        this.states.get(key),
        nowMs,
      );
      this.states.set(key, nextState);
      if (snapped) {
        anySnapped = true;
      }
    });

    for (const key of this.states.keys()) {
      if (!activeKeys.has(key)) {
        this.states.delete(key);
      }
    }

    return anySnapped;
  }
}
