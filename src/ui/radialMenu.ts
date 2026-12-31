import type { GestureFrame, Point3D } from '../shared/contracts';

export interface RadialMenuItem {
  id: string;
  kicker: string;
  value: string;
  onActivate: () => void;
}

export interface RadialPointerState {
  x: number;
  y: number;
  hoveredId: string | null;
  progress: number;
}

export interface RadialMenuUpdateResult {
  pointer: RadialPointerState | null;
  hoveredId: string | null;
  activatedId: string | null;
}

const DOUBLE_TAP_WINDOW_MS = 1000;
const SLICE_COOLDOWN_MS = 650;
const TAP_DIP_THRESHOLD = 0.018;

/**
 * Pure finger-tap pulse detector for Radial Menu activation.
 * Hovering never triggers; tapping the index finger down/inward twice selects an option.
 */
export function detectFingerTapEdge(
  landmarks: readonly Point3D[],
  prevTipY: number | null,
  prevDown: boolean
): { edgeDown: boolean; isDown: boolean; tipY: number | null } {
  const tip = landmarks[8];
  const pip = landmarks[6];
  if (!tip || !pip) {
    return { edgeDown: false, isDown: false, tipY: null };
  }

  const curledTap = tip.y >= pip.y - 0.008;
  const rapidDip = prevTipY !== null && tip.y - prevTipY >= TAP_DIP_THRESHOLD;
  const isDown = curledTap || rapidDip;
  const edgeDown = isDown && !prevDown;
  return { edgeDown, isDown, tipY: tip.y };
}

/**
 * Pure radial geometry helper: maps a cursor offset `(dx, dy)` from the wheel center
 * to either `'center'` (close hub), `null` (outside), or the slice index `[0..count-1]`.
 */
export function pickRadialSliceIndex(
  dx: number,
  dy: number,
  sliceCount: number,
  innerRadiusPx: number = 42,
  outerRadiusPx: number = 220
): number | 'center' | null {
  const dist = Math.hypot(dx, dy);
  if (dist <= innerRadiusPx) {
    return 'center';
  }
  if (dist > outerRadiusPx || sliceCount <= 0) {
    return null;
  }

  const rawAngle = Math.atan2(dy, dx) + Math.PI / 2;
  const normalized = ((rawAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const sectorSize = (Math.PI * 2) / sliceCount;
  return Math.floor((normalized + sectorSize / 2) / sectorSize) % sliceCount;
}

/**
 * Circular Radial Menu activated by Double Clap (and closed by Single Clap).
 * While open, sliding your hand around the wheel highlights and activates options
 * via brief slide-hold (~0.6s) or click — zero pinch or snap gestures needed.
 */
export class RadialMenuController {
  private readonly stageElement: HTMLElement;
  private readonly videoElement: HTMLVideoElement;
  private readonly rootEl: HTMLElement;
  private readonly ringEl: HTMLElement;
  private readonly centerBtnEl: HTMLButtonElement;
  private readonly items: RadialMenuItem[];
  private readonly onCloseRequest: () => void;

  private mirrored: boolean;
  private isOpen = false;
  private nodeMap = new Map<string, HTMLElement>();
  private valueNodeMap = new Map<string, HTMLElement>();
  private hoveredId: string | null = null;
  private tapCount = 0;
  private firstTapAtMs = 0;
  private prevTipY: number | null = null;
  private prevTapDown = false;
  private cooldownUntilMs = 0;

  constructor(options: {
    stageElement: HTMLElement;
    videoElement: HTMLVideoElement;
    rootEl: HTMLElement;
    ringEl: HTMLElement;
    centerBtnEl: HTMLButtonElement;
    items: RadialMenuItem[];
    mirrored?: boolean;
    onCloseRequest: () => void;
  }) {
    this.stageElement = options.stageElement;
    this.videoElement = options.videoElement;
    this.rootEl = options.rootEl;
    this.ringEl = options.ringEl;
    this.centerBtnEl = options.centerBtnEl;
    this.items = options.items;
    this.mirrored = options.mirrored ?? false;
    this.onCloseRequest = options.onCloseRequest;

    this.centerBtnEl.addEventListener('click', () => {
      this.onCloseRequest();
    });

    this.renderSlices();
  }

  public setMirrored(mirrored: boolean): void {
    this.mirrored = mirrored;
  }

  public setOpen(open: boolean): void {
    this.isOpen = open;
    this.rootEl.hidden = !open;
    this.hoveredId = null;
    this.tapCount = 0;
    this.firstTapAtMs = 0;
    this.prevTipY = null;
    this.prevTapDown = false;
    this.clearHighlights();
  }

  public getOpen(): boolean {
    return this.isOpen;
  }

  public setItemValue(id: string, value: string): void {
    const valNode = this.valueNodeMap.get(id);
    if (valNode) {
      valNode.textContent = value;
    }
  }

  public update(frame: GestureFrame | null, nowMs = performance.now()): RadialMenuUpdateResult {
    if (!this.isOpen || !frame || !frame.isPresent || frame.landmarks.length < 21) {
      this.hoveredId = null;
      this.tapCount = 0;
      this.firstTapAtMs = 0;
      this.prevTipY = null;
      this.prevTapDown = false;
      this.clearHighlights();
      return { pointer: null, hoveredId: null, activatedId: null };
    }

    const stageRect = this.stageElement.getBoundingClientRect();
    const ringRect = this.ringEl.getBoundingClientRect();
    if (stageRect.width <= 0 || ringRect.width <= 0) {
      return { pointer: null, hoveredId: null, activatedId: null };
    }

    const hands = [frame, ...(frame.secondaryHands ?? [])].filter(
      (h) => h.isPresent && h.landmarks.length >= 21
    );
    const activeHand = hands[0];
    const tip = activeHand?.landmarks[8] ?? activeHand?.landmarks[9];
    if (!tip || !activeHand) {
      return { pointer: null, hoveredId: null, activatedId: null };
    }

    const tap = detectFingerTapEdge(activeHand.landmarks, this.prevTipY, this.prevTapDown);
    this.prevTipY = tap.tipY;
    this.prevTapDown = tap.isDown;

    const localPt = this.projectToStage(tip, stageRect.width, stageRect.height);
    const clientX = stageRect.left + localPt.x;
    const clientY = stageRect.top + localPt.y;

    const centerX = ringRect.left + ringRect.width / 2;
    const centerY = ringRect.top + ringRect.height / 2;
    const dx = clientX - centerX;
    const dy = clientY - centerY;

    const outerRadius = Math.max(210, ringRect.width * 0.65);
    const picked = pickRadialSliceIndex(dx, dy, this.items.length, 44, outerRadius);

    let nextHoveredId: string | null = null;
    if (picked === 'center') {
      nextHoveredId = 'center-close';
    } else if (typeof picked === 'number' && this.items[picked]) {
      nextHoveredId = this.items[picked].id;
    }

    if (this.hoveredId !== nextHoveredId) {
      this.hoveredId = nextHoveredId;
      this.tapCount = 0;
      this.firstTapAtMs = 0;
    }

    if (this.tapCount === 1 && nowMs - this.firstTapAtMs > DOUBLE_TAP_WINDOW_MS) {
      this.tapCount = 0;
      this.firstTapAtMs = 0;
    }

    this.clearHighlights();
    if (nextHoveredId === 'center-close') {
      this.centerBtnEl.classList.add('is-radial-hover');
    } else if (nextHoveredId) {
      this.nodeMap.get(nextHoveredId)?.classList.add('is-radial-hover');
    }

    if (!nextHoveredId || nextHoveredId === 'center-close') {
      return {
        pointer: { x: localPt.x, y: localPt.y, hoveredId: nextHoveredId, progress: 0 },
        hoveredId: nextHoveredId,
        activatedId: null
      };
    }

    const inCooldown = nowMs < this.cooldownUntilMs;
    let activatedId: string | null = null;

    if (!inCooldown && tap.edgeDown) {
      if (this.tapCount === 0) {
        this.tapCount = 1;
        this.firstTapAtMs = nowMs;
      } else {
        this.tapCount = 0;
        this.firstTapAtMs = 0;
        this.cooldownUntilMs = nowMs + SLICE_COOLDOWN_MS;
        activatedId = nextHoveredId;
        this.triggerItemById(nextHoveredId);
      }
    }

    const progress = activatedId ? 1 : this.tapCount === 1 ? 0.5 : 0;

    return {
      pointer: { x: localPt.x, y: localPt.y, hoveredId: nextHoveredId, progress },
      hoveredId: nextHoveredId,
      activatedId
    };
  }

  private triggerItemById(id: string): void {
    const item = this.items.find((i) => i.id === id);
    const el = this.nodeMap.get(id);
    if (el) {
      el.classList.add('is-radial-triggered');
      window.setTimeout(() => el.classList.remove('is-radial-triggered'), 220);
    }
    item?.onActivate();
  }

  private renderSlices(): void {
    this.ringEl.innerHTML = '';
    this.nodeMap.clear();
    this.valueNodeMap.clear();

    const count = this.items.length;
    const radiusPct = 39;

    this.items.forEach((item, index) => {
      const angle = -Math.PI / 2 + (index / count) * Math.PI * 2;
      const xPct = 50 + Math.cos(angle) * radiusPct;
      const yPct = 50 + Math.sin(angle) * radiusPct;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'radial-slice';
      btn.style.left = `${xPct.toFixed(2)}%`;
      btn.style.top = `${yPct.toFixed(2)}%`;
      btn.dataset.radialId = item.id;

      const kicker = document.createElement('span');
      kicker.className = 'radial-kicker';
      kicker.textContent = item.kicker;

      const val = document.createElement('strong');
      val.className = 'radial-value';
      val.textContent = item.value;

      btn.append(kicker, val);
      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        btn.classList.add('is-radial-hover');
      });
      btn.addEventListener('dblclick', (event) => {
        event.stopPropagation();
        this.triggerItemById(item.id);
      });

      this.ringEl.appendChild(btn);
      this.nodeMap.set(item.id, btn);
      this.valueNodeMap.set(item.id, val);
    });
  }

  private clearHighlights(): void {
    this.centerBtnEl.classList.remove('is-radial-hover');
    for (const node of this.nodeMap.values()) {
      node.classList.remove('is-radial-hover');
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
