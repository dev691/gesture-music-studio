import type { GestureFrame, Point3D } from '../shared/contracts';

export interface ClapMenuState {
  inContact: boolean;
  firstClapAtMs: number;
  cooldownUntilMs: number;
}

export const CLAP_CONTACT_DISTANCE = 0.16;
export const CLAP_RELEASE_DISTANCE = 0.24;
export const DOUBLE_CLAP_WINDOW_MS = 1200;
export const CLAP_TRANSITION_COOLDOWN_MS = 850;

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
 * Pure clap-based mode state machine:
 * - While `menuOpen === false` (Playing Mode): requires **Double Clap (2x)** to open the menu & mute instruments.
 * - While `menuOpen === true` (Menu Mode): a **Single Clap (1x)** closes the menu & re-activates instruments.
 */
export function evaluateClapModeToggle(
  palmDistance: number | null,
  menuOpen: boolean,
  prevState: ClapMenuState | undefined,
  nowMs: number
): {
  nextMenuOpen: boolean;
  toggled: boolean;
  firstClapArmed: boolean;
  nextState: ClapMenuState;
} {
  const state: ClapMenuState = prevState ?? {
    inContact: false,
    firstClapAtMs: 0,
    cooldownUntilMs: 0
  };

  if (palmDistance === null) {
    const armedValid =
      !menuOpen && state.firstClapAtMs > 0 && nowMs - state.firstClapAtMs <= DOUBLE_CLAP_WINDOW_MS;
    return {
      nextMenuOpen: menuOpen,
      toggled: false,
      firstClapArmed: armedValid,
      nextState: {
        ...state,
        inContact: false,
        firstClapAtMs: armedValid ? state.firstClapAtMs : 0
      }
    };
  }

  if (nowMs < state.cooldownUntilMs) {
    return {
      nextMenuOpen: menuOpen,
      toggled: false,
      firstClapArmed: false,
      nextState: {
        ...state,
        inContact: palmDistance <= CLAP_CONTACT_DISTANCE,
        firstClapAtMs: 0
      }
    };
  }

  const armedValid =
    !menuOpen && state.firstClapAtMs > 0 && nowMs - state.firstClapAtMs <= DOUBLE_CLAP_WINDOW_MS;

  if (!state.inContact && palmDistance <= CLAP_CONTACT_DISTANCE) {
    // Inside Menu Mode: a single clap exits back to musical instruments
    if (menuOpen) {
      return {
        nextMenuOpen: false,
        toggled: true,
        firstClapArmed: false,
        nextState: {
          inContact: true,
          firstClapAtMs: 0,
          cooldownUntilMs: nowMs + CLAP_TRANSITION_COOLDOWN_MS
        }
      };
    }

    // Inside Playing Mode: second clap within window opens the Radial Menu
    if (armedValid) {
      return {
        nextMenuOpen: true,
        toggled: true,
        firstClapArmed: false,
        nextState: {
          inContact: true,
          firstClapAtMs: 0,
          cooldownUntilMs: nowMs + CLAP_TRANSITION_COOLDOWN_MS
        }
      };
    }

    // First clap arms double-clap
    return {
      nextMenuOpen: false,
      toggled: false,
      firstClapArmed: true,
      nextState: {
        inContact: true,
        firstClapAtMs: nowMs,
        cooldownUntilMs: state.cooldownUntilMs
      }
    };
  }

  if (state.inContact && palmDistance >= CLAP_RELEASE_DISTANCE) {
    return {
      nextMenuOpen: menuOpen,
      toggled: false,
      firstClapArmed: armedValid,
      nextState: {
        ...state,
        inContact: false,
        firstClapAtMs: armedValid ? state.firstClapAtMs : 0
      }
    };
  }

  return {
    nextMenuOpen: menuOpen,
    toggled: false,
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
 * Tracks both visible hands for Double-Clap (open menu) and Single-Clap (resume instruments).
 */
export class ClapMenuDetector {
  private state: ClapMenuState = {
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
    menuOpen: boolean,
    nowMs = performance.now()
  ): { nextMenuOpen: boolean; toggled: boolean; firstClapArmed: boolean } {
    if (!frame || !frame.isPresent || !frame.secondaryHands?.length) {
      const res = evaluateClapModeToggle(null, menuOpen, this.state, nowMs);
      this.state = res.nextState;
      return {
        nextMenuOpen: res.nextMenuOpen,
        toggled: false,
        firstClapArmed: res.firstClapArmed
      };
    }

    const dist = computePalmDistance(
      frame.landmarks,
      frame.secondaryHands[0]?.landmarks ?? []
    );
    const res = evaluateClapModeToggle(dist, menuOpen, this.state, nowMs);
    this.state = res.nextState;
    return {
      nextMenuOpen: res.nextMenuOpen,
      toggled: res.toggled,
      firstClapArmed: res.firstClapArmed
    };
  }
}
