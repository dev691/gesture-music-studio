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

const DWELL_ACTIVATION_MS = 620;
const TRIGGER_COOLDOWN_MS = 850;

/**
 * Projects normalized [0..1] hand landmarks into stage viewport coordinates
 * and drives dwell-to-click or pinch-to-click interactions on on-screen HUD tiles.
 */
export class GestureHudController {
  private readonly stageElement: HTMLElement;
  private readonly videoElement: HTMLVideoElement;
  private readonly tiles: AirTouchTile[];
  private mirrored: boolean;

  private activeTileId: string | null = null;
  private hoverStartMs = 0;
  private cooldownUntilMs = 0;
  private prevPinchState = false;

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

  public reset(): void {
    this.activeTileId = null;
    this.hoverStartMs = 0;
    this.prevPinchState = false;
    this.clearTileVisualStates();
  }

  public update(frame: GestureFrame | null, nowMs = performance.now()): GestureHudResult {
    if (!frame || !frame.isPresent) {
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
      this.hoverStartMs = 0;
      this.prevPinchState = false;
      return { pointers, isHoveringControls: false };
    }

    matchedTile.element.classList.add('is-air-hover');

    if (this.activeTileId !== matchedTile.id) {
      this.activeTileId = matchedTile.id;
      this.hoverStartMs = nowMs;
      this.prevPinchState = matchedPinch;
    }

    const inCooldown = nowMs < this.cooldownUntilMs;
    const elapsed = Math.max(0, nowMs - this.hoverStartMs);
    const dwellProgress = inCooldown ? 0 : Math.min(1, elapsed / DWELL_ACTIVATION_MS);
    const risingPinch = matchedPinch && !this.prevPinchState;
    this.prevPinchState = matchedPinch;

    for (const p of pointers) {
      if (p.hoveredTileId === matchedTile.id) {
        p.progress = dwellProgress;
      }
    }

    matchedTile.element.style.setProperty('--dwell-progress', `${Math.round(dwellProgress * 100)}%`);

    if (!inCooldown && (dwellProgress >= 1 || risingPinch)) {
      this.cooldownUntilMs = nowMs + TRIGGER_COOLDOWN_MS;
      this.hoverStartMs = nowMs;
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
      tile.element.classList.remove('is-air-hover');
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
