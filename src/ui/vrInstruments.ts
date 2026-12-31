import type { GestureFrame, Point3D, VrInstrumentZoneId } from '../shared/contracts';

export interface VrZoneRect {
  id: VrInstrumentZoneId;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface VrStrikeEvent {
  zoneId: VrInstrumentZoneId;
  handKey: string;
  pitchNorm: number;
  paceNorm: number;
  toneNorm: number;
}

export interface VrStageUpdateResult {
  hoveredZones: VrInstrumentZoneId[];
  strikes: VrStrikeEvent[];
}

export interface HandZoneTrackerState {
  lastZoneId: VrInstrumentZoneId | null;
  lastClientY: number;
  lastPinch: boolean;
  lastStrikeByZone: Partial<Record<VrInstrumentZoneId, number>>;
}

const STRIKE_COOLDOWN_MS = 160;
const DOWNWARD_STRIKE_PX = 14;

/**
 * Pure hit-test helper matching a client-space point against visible VR instrument pads.
 */
export function findZoneAtPoint(
  clientX: number,
  clientY: number,
  zones: readonly VrZoneRect[],
): VrInstrumentZoneId | null {
  for (const zone of zones) {
    if (
      clientX >= zone.left &&
      clientX <= zone.right &&
      clientY >= zone.top &&
      clientY <= zone.bottom
    ) {
      return zone.id;
    }
  }
  return null;
}

/**
 * Pure strike detector: triggers when a hand enters a VR instrument pad,
 * pinches inside it, or performs a fast downward strike inside it (with cooldown).
 */
export function evaluateHandZoneStrike(
  handKey: string,
  clientX: number,
  clientY: number,
  handFrame: Pick<GestureFrame, 'triggerActive' | 'pitchNorm' | 'paceNorm' | 'toneNorm'>,
  zones: readonly VrZoneRect[],
  prevState: HandZoneTrackerState | undefined,
  nowMs: number,
): {
  hoveredZoneId: VrInstrumentZoneId | null;
  strike: VrStrikeEvent | null;
  nextState: HandZoneTrackerState;
} {
  const state: HandZoneTrackerState = prevState ?? {
    lastZoneId: null,
    lastClientY: clientY,
    lastPinch: false,
    lastStrikeByZone: {},
  };

  const hoveredZoneId = findZoneAtPoint(clientX, clientY, zones);
  const risingPinch = handFrame.triggerActive && !state.lastPinch;
  const downwardStrike = clientY - state.lastClientY >= DOWNWARD_STRIKE_PX;
  const enteredNewZone = hoveredZoneId !== null && hoveredZoneId !== state.lastZoneId;

  let strike: VrStrikeEvent | null = null;
  const nextCooldowns = { ...state.lastStrikeByZone };

  if (hoveredZoneId !== null) {
    const lastHitMs = nextCooldowns[hoveredZoneId] ?? -Infinity;
    const cooldownElapsed = nowMs - lastHitMs >= STRIKE_COOLDOWN_MS;

    if (cooldownElapsed && (enteredNewZone || risingPinch || downwardStrike)) {
      const matchedRect = zones.find((z) => z.id === hoveredZoneId);
      const localPitch =
        matchedRect && matchedRect.bottom > matchedRect.top
          ? Math.max(
              0,
              Math.min(
                1,
                1 - (clientY - matchedRect.top) / (matchedRect.bottom - matchedRect.top),
              ),
            )
          : handFrame.pitchNorm;

      strike = {
        zoneId: hoveredZoneId,
        handKey,
        pitchNorm: localPitch,
        paceNorm: handFrame.paceNorm,
        toneNorm: handFrame.toneNorm,
      };
      nextCooldowns[hoveredZoneId] = nowMs;
    }
  }

  return {
    hoveredZoneId,
    strike,
    nextState: {
      lastZoneId: hoveredZoneId,
      lastClientY: clientY,
      lastPinch: handFrame.triggerActive,
      lastStrikeByZone: nextCooldowns,
    },
  };
}

/**
 * Manages the visible AR/VR instrument pads overlaid on the full-screen camera stage.
 * Supports simultaneous 2-hand air strikes as well as direct pointer/touch taps.
 */
export class VrInstrumentStage {
  private readonly stageElement: HTMLElement;
  private readonly videoElement: HTMLVideoElement;
  private readonly zoneElements: Map<VrInstrumentZoneId, HTMLElement>;
  private readonly onManualTap?: (zoneId: VrInstrumentZoneId) => void;
  private mirrored: boolean;
  private enabled = true;
  private handStates = new Map<string, HandZoneTrackerState>();

  constructor(options: {
    stageElement: HTMLElement;
    videoElement: HTMLVideoElement;
    zoneElements: Map<VrInstrumentZoneId, HTMLElement>;
    mirrored?: boolean;
    onManualTap?: (zoneId: VrInstrumentZoneId) => void;
  }) {
    this.stageElement = options.stageElement;
    this.videoElement = options.videoElement;
    this.zoneElements = options.zoneElements;
    this.mirrored = options.mirrored ?? true;
    this.onManualTap = options.onManualTap;

    for (const [zoneId, el] of this.zoneElements.entries()) {
      el.addEventListener('pointerdown', (event) => {
        event.stopPropagation();
        this.flashZone(zoneId);
        this.onManualTap?.(zoneId);
      });
    }
  }

  public setMirrored(mirrored: boolean): void {
    this.mirrored = mirrored;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.reset();
    }
  }

  public reset(): void {
    this.handStates.clear();
    for (const el of this.zoneElements.values()) {
      el.classList.remove('is-vr-hover', 'is-vr-struck');
    }
  }

  public update(frame: GestureFrame | null, nowMs = performance.now()): VrStageUpdateResult {
    if (!this.enabled || !frame || !frame.isPresent) {
      this.handStates.clear();
      this.clearHoverStates();
      return { hoveredZones: [], strikes: [] };
    }

    const stageRect = this.stageElement.getBoundingClientRect();
    if (stageRect.width <= 0 || stageRect.height <= 0) {
      return { hoveredZones: [], strikes: [] };
    }

    const zones = this.measureZones();
    const hands = [frame, ...(frame.secondaryHands ?? [])].filter(
      (h) => h.isPresent && h.landmarks.length >= 21,
    );

    const hoveredSet = new Set<VrInstrumentZoneId>();
    const strikes: VrStrikeEvent[] = [];
    const activeKeys = new Set<string>();

    hands.forEach((hand, idx) => {
      const tip = hand.landmarks[8] ?? hand.landmarks[12];
      if (!tip) return;

      const key = hand.handedness !== 'Unknown' ? `${hand.handedness}-${idx}` : `hand-${idx}`;
      activeKeys.add(key);

      const local = this.projectToStage(tip, stageRect.width, stageRect.height);
      const clientX = stageRect.left + local.x;
      const clientY = stageRect.top + local.y;

      const result = evaluateHandZoneStrike(
        key,
        clientX,
        clientY,
        hand,
        zones,
        this.handStates.get(key),
        nowMs,
      );

      this.handStates.set(key, result.nextState);

      if (result.hoveredZoneId) {
        hoveredSet.add(result.hoveredZoneId);
      }
      if (result.strike) {
        strikes.push(result.strike);
        this.flashZone(result.strike.zoneId);
      }
    });

    for (const key of this.handStates.keys()) {
      if (!activeKeys.has(key)) {
        this.handStates.delete(key);
      }
    }

    for (const [zoneId, el] of this.zoneElements.entries()) {
      el.classList.toggle('is-vr-hover', hoveredSet.has(zoneId));
    }

    return {
      hoveredZones: Array.from(hoveredSet),
      strikes,
    };
  }

  public flashZone(zoneId: VrInstrumentZoneId): void {
    const el = this.zoneElements.get(zoneId);
    if (!el) return;
    el.classList.remove('is-vr-struck');
    // Force reflow so rapid consecutive strikes retrigger the pulse animation
    void el.offsetWidth;
    el.classList.add('is-vr-struck');
    window.setTimeout(() => {
      el.classList.remove('is-vr-struck');
    }, 220);
  }

  private clearHoverStates(): void {
    for (const el of this.zoneElements.values()) {
      el.classList.remove('is-vr-hover');
    }
  }

  private measureZones(): VrZoneRect[] {
    const rects: VrZoneRect[] = [];
    for (const [id, el] of this.zoneElements.entries()) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        rects.push({
          id,
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
        });
      }
    }
    return rects;
  }

  private projectToStage(
    point: Point3D,
    stageWidth: number,
    stageHeight: number,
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
      y: offsetY + point.y * drawHeight,
    };
  }
}
