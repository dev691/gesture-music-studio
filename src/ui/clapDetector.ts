import type { GestureFrame, Point3D } from '../shared/contracts';

export interface DoubleClapState {
  inContact: boolean;
  firstClapAtMs: number;
  cooldownUntilMs: number;
}

export const CLAP_CONTACT_DISTANCE = 0.16;
export const CLAP_RELEASE_DISTANCE = 0.24;
export const DOUBLE_CLAP_WINDOW_MS = 1200;
export const DOUBLE_CLAP_COOLDOWN_MS = 1000;

/**
 * Computes normalized 2D screen distance between two hands' palm centers (#9 middle MCP).
 */
export function computePalmDistance(
  landmarksA: readonly Point3D[],
  landmarksB: readonly Point3D[]
): number | null {
  const palmA = landmarksA[9] ?? landmarksA[0];
  const palmB = landmarksB[9] ?? landmarksB[0];
  if (!palmA || !palmB) return null;
  return Math.hypot(palmA.x - palmB.x, palmA.y - palmB.y);
}

/**
 * Pure state machine detecting two deliberate hand claps (`dist <= 0.16` separated by `dist >= 0.24`)
 * within `DOUBLE_CLAP_WINDOW_MS` so normal instrument playing never accidentally opens the menu.
 */
export function evaluateDoubleClap(
  palmDistance: number | null,
  prevState: DoubleClapState | undefined,
  nowMs: number
): { clappedTwice: boolean; firstClapArmed: boolean; nextState: DoubleClapState } {
  const state: DoubleClapState = prevState ?? {
    inContact: false,
    firstClapAtMs: 0,
    cooldownUntilMs: 0
  };

  if (palmDistance === null || nowMs < state.cooldownUntilMs) {
    return {
      clappedTwice: false,
      firstClapArmed: false,
      nextState: {
        ...state,
        inContact: false,
        firstClapAtMs: 0
      }
    };
  }

  const armedValid =
    state.firstClapAtMs > 0 && nowMs - state.firstClapAtMs <= DOUBLE_CLAP_WINDOW_MS;

  if (!state.inContact && palmDistance <= CLAP_CONTACT_DISTANCE) {
    if (armedValid) {
      return {
        clappedTwice: true,
        firstClapArmed: false,
        nextState: {
          inContact: true,
          firstClapAtMs: 0,
          cooldownUntilMs: nowMs + DOUBLE_CLAP_COOLDOWN_MS
        }
      };
    }

    return {
      clappedTwice: false,
      firstClapArmed: true,
      nextState: {
        ...state,
        inContact: true,
        firstClapAtMs: nowMs
      }
    };
  }

  if (state.inContact && palmDistance >= CLAP_RELEASE_DISTANCE) {
    return {
      clappedTwice: false,
      firstClapArmed: armedValid,
      nextState: {
        ...state,
        inContact: false,
        firstClapAtMs: armedValid ? state.firstClapAtMs : 0
      }
    };
  }

  return {
    clappedTwice: false,
    firstClapArmed: armedValid,
    nextState: armedValid
      ? state
      : {
          ...state,
          firstClapAtMs: 0
        }
  };
}

/**
 * Tracks both visible hands and fires when the user claps both hands together twice.
 */
export class DoubleClapDetector {
  private state: DoubleClapState = {
    inContact: false,
    firstClapAtMs: 0,
    cooldownUntilMs: 0
  };

  public reset(): void {
    this.state = {
      inContact: false,
      firstClapAtMs: 0,
      cooldownUntilMs: 0
    };
  }

  public update(
    frame: GestureFrame | null,
    nowMs = performance.now()
  ): { triggered: boolean; firstClapArmed: boolean } {
    if (!frame || !frame.isPresent || !frame.secondaryHands?.length) {
      const armedValid =
        this.state.firstClapAtMs > 0 && nowMs - this.state.firstClapAtMs <= DOUBLE_CLAP_WINDOW_MS;
      this.state = {
        ...this.state,
        inContact: false,
        firstClapAtMs: armedValid ? this.state.firstClapAtMs : 0
      };
      return { triggered: false, firstClapArmed: armedValid };
    }

    const handA = frame.landmarks;
    const handB = frame.secondaryHands[0]?.landmarks ?? [];
    const dist = computePalmDistance(handA, handB);

    const res = evaluateDoubleClap(dist, this.state, nowMs);
    this.state = res.nextState;
    return {
      triggered: res.clappedTwice,
      firstClapArmed: res.firstClapArmed
    };
  }
}
