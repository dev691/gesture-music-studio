import type { GestureFrame, Point3D } from '../shared/contracts';

export interface AirTouchTile {
  id: string;
  element: HTMLElement;
  onActivate: () => void;
}

export interface AirPointerRenderState {
  x: number;
  y: number;
  progress: number;
  hoveredTileId: string | null;
}

export interface GestureHudResult {
  pointers: AirPointerRenderState[];
  isHoveringControls: boolean;
}

export interface DoublePinchState {
  armedTileId: string | null;
  armedAtMs: number;
  cooldownUntilMs: number;
}

export const DOUBLE_PINCH_WINDOW_MS = 950;
export const TRIGGER_COOLDOWN_MS = 550;

/**
 * Pure state machine requiring two deliberate pinches within `DOUBLE_PINCH_WINDOW_MS`
 * on the same option tile before activating it, preventing accidental single-pass toggles.
 */
export function evaluateDoublePinchActivation(
  tileId: string,
  risingPinch: boolean,
  prevState: DoublePinchState,
  nowMs: number
): {
  activated: boolean;
  progress: number;
  nextState: DoublePinchState;
} {
  const isArmedValid =
    prevState.armedTileId === tileId &&
    nowMs - prevState.armedAtMs <= DOUBLE_PINCH_WINDOW_MS;

  if (nowMs < prevState.cooldownUntilMs) {
    return {
      activated: false,
      progress: 0,
      nextState: { ...prevState, armedTileId: null, armedAtMs: 0 }
    };
  }

  if (!risingPinch) {
    return {
      activated: false,
      progress: isArmedValid ? 0.5 : 0,
      nextState: isArmedValid
        ? prevState
        : { ...prevState, armedTileId: null, armedAtMs: 0 }
    };
  }

  if (isArmedValid) {
    return {
      activated: true,
      progress: 1,
      nextState: {
        armedTileId: null,
        armedAtMs: 0,
        cooldownUntilMs: nowMs + TRIGGER_COOLDOWN_MS
      }
    };
  }

  return {
    activated: false,
    progress: 0.5,
    nextState: {
      ...prevState,
      armedTileId: tileId,
      armedAtMs: nowMs
    }
  };
}

/**
 * Projects normalized [0..1] hand landmarks into stage viewport coordinates
 * and requires an intentional double-pinch (or double-click) on option tiles.
 */
export class GestureHudController {
  private readonly stageElement: HTMLElement;
  private readonly videoElement: HTMLVideoElement;
  private readonly tiles: AirTouchTile[];
  private mirrored: boolean;

  private activeTileId: string | null = null;
  private prevPinchState = false;
  private cursorEnabled = false;
  private pinchState: DoublePinchState = {
    armedTileId: null,
    armedAtMs: 0,
    cooldownUntilMs: 0
  };

  constructor(options: {
    stageElement: HTMLElement;
    videoElement: HTMLVideoElement;
    tiles: AirTouchTile[];
    mirrored?: boolean;
  }) {
    this.stageElement = options.stageElement;
    this.videoElement = options.videoElement;
    this.tiles = options.tiles;
    this.mirrored = options.mirrored ?? true;
  }

  public setMirrored(mirrored: boolean): void {
    this.mirrored = mirrored;
  }

  public setCursorEnabled(enabled: boolean): void {
    this.cursorEnabled = enabled;
    if (!enabled) {
      this.reset();
    }
  }

  public isCursorEnabled(): boolean {
    return this.cursorEnabled;
  }

  public reset(): void {
    this.activeTileId = null;
    this.prevPinchState = false;
    this.pinchState = {
      armedTileId: null,
      armedAtMs: 0,
      cooldownUntilMs: 0
    };
    this.clearTileVisualStates();
  }

  public update(frame: GestureFrame | null, nowMs = performance.now()): GestureHudResult {
    if (!this.cursorEnabled || !frame || !frame.isPresent) {
      this.reset();
      return { pointers: [], isHoveringControls: false };
    }

    const stageRect = this.stageElement.getBoundingClientRect();
    if (stageRect.width <= 0 || stageRect.height <= 0) {
      return { pointers: [], isHoveringControls: false };
    }

    const hands = [frame, ...(frame.secondaryHands ?? [])].filter(
      (h) => h.isPresent && h.landmarks.length >= 21
    );

    const pointers: AirPointerRenderState[] = [];
    let matchedTile: AirTouchTile | null = null;
    let matchedPinch = false;

    for (const hand of hands) {
      const indexTip = hand.landmarks[8];
      if (!indexTip) continue;

      const localPoint = this.projectToStage(indexTip, stageRect.width, stageRect.height);
      const clientX = stageRect.left + localPoint.x;
      const clientY = stageRect.top + localPoint.y;

      let hoveredTile: AirTouchTile | null = null;
      for (const tile of this.tiles) {
        const rect = tile.element.getBoundingClientRect();
        if (
          clientX >= rect.left &&
          clientX <= rect.right &&
          clientY >= rect.top &&
          clientY <= rect.bottom
        ) {
          hoveredTile = tile;
          break;
        }
      }

      if (hoveredTile && !matchedTile) {
        matchedTile = hoveredTile;
        matchedPinch = hand.triggerActive;
      }

      pointers.push({
        x: localPoint.x,
        y: localPoint.y,
        progress: 0,
        hoveredTileId: hoveredTile ? hoveredTile.id : null
      });
    }

    this.clearTileVisualStates();

    if (!matchedTile) {
      this.activeTileId = null;
      this.prevPinchState = false;
      this.pinchState = {
        ...this.pinchState,
        armedTileId: null,
        armedAtMs: 0
      };
      return { pointers, isHoveringControls: false };
    }

    matchedTile.element.classList.add('is-air-hover');

    if (this.activeTileId !== matchedTile.id) {
      this.activeTileId = matchedTile.id;
      this.prevPinchState = matchedPinch;
    }

    const risingPinch = matchedPinch && !this.prevPinchState;
    this.prevPinchState = matchedPinch;

    const evalResult = evaluateDoublePinchActivation(
      matchedTile.id,
      risingPinch,
      this.pinchState,
      nowMs
    );
    this.pinchState = evalResult.nextState;

    for (const p of pointers) {
      if (p.hoveredTileId === matchedTile.id) {
        p.progress = evalResult.progress;
      }
    }

    matchedTile.element.classList.toggle('is-air-armed', evalResult.progress === 0.5);
    matchedTile.element.style.setProperty(
      '--dwell-progress',
      `${Math.round(evalResult.progress * 100)}%`
    );

    if (evalResult.activated) {
      matchedTile.element.classList.add('is-air-triggered');
      window.setTimeout(() => {
        matchedTile?.element.classList.remove('is-air-triggered');
      }, 260);
      matchedTile.onActivate();
    }

    return { pointers, isHoveringControls: true };
  }

  private clearTileVisualStates(): void {
    for (const tile of this.tiles) {
      tile.element.classList.remove('is-air-hover', 'is-air-armed');
      tile.element.style.setProperty('--dwell-progress', '0%');
    }
  }

  private projectToStage(
    point: Point3D,
    stageWidth: number,
    stageHeight: number
  ): { x: number; y: number } {
    const vw = this.videoElement.videoWidth;
    const vh = this.videoElement.videoHeight;

    let offsetX = 0;
    let offsetY = 0;
    let drawWidth = stageWidth;
    let drawHeight = stageHeight;

    if (vw > 0 && vh > 0) {
      const scale = Math.max(stageWidth / vw, stageHeight / vh);
      drawWidth = vw * scale;
      drawHeight = vh * scale;
      offsetX = (stageWidth - drawWidth) / 2;
      offsetY = (stageHeight - drawHeight) / 2;
    }

    const nx = this.mirrored ? 1 - point.x : point.x;
    return {
      x: offsetX + nx * drawWidth,
      y: offsetY + point.y * drawHeight
    };
  }
}
