import type { AudioStatus, GestureFrame, Point3D } from '../shared/contracts';
import { HAND_CONNECTIONS } from '../vision/gestureExtractor';
import type { AirPointerRenderState } from './gestureHud';
import type { RadialPointerState } from './radialMenu';

const FINGERTIP_INDICES = new Set([4, 8, 12, 16, 20]);
const PINCH_TARGET_LANDMARKS: Record<1 | 2 | 3 | 4, number> = {
  1: 8,
  2: 12,
  3: 16,
  4: 20
};

export interface CanvasOverlayOptions {
  canvas: HTMLCanvasElement;
  video: HTMLVideoElement;
  mirrored?: boolean;
}

interface CoverTransform {
  offsetX: number;
  offsetY: number;
  drawWidth: number;
  drawHeight: number;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function lerp(current: number, target: number, alpha: number): number {
  return current + (target - current) * alpha;
}

export class CanvasOverlay {
  private readonly canvas: HTMLCanvasElement;
  private readonly video: HTMLVideoElement;
  private readonly ctx: CanvasRenderingContext2D;
  private mirrored: boolean;
  private cssWidth = 0;
  private cssHeight = 0;
  private dpr = 1;
  private smoothPitch = 0;
  private smoothPace = 0;
  private smoothTone = 0.5;
  private resizeObserver: ResizeObserver | null = null;

  constructor(options: CanvasOverlayOptions) {
    this.canvas = options.canvas;
    this.video = options.video;
    this.mirrored = options.mirrored ?? true;

    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas context for gesture overlay.');
    }
    this.ctx = ctx;
    this.syncDimensions();

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.syncDimensions());
      this.resizeObserver.observe(this.canvas);
    }
  }

  public setMirrored(mirrored: boolean): void {
    this.mirrored = mirrored;
  }

  public clear(): void {
    this.syncDimensions();
    this.ctx.clearRect(0, 0, this.cssWidth, this.cssHeight);
  }

  public render(
    frame: GestureFrame | null,
    audioStatus: AudioStatus,
    options?: {
      showHudBars?: boolean;
      showCursor?: boolean;
      airPointers?: AirPointerRenderState[];
      radialPointer?: RadialPointerState | null;
    }
  ): void {
    this.syncDimensions();
    const width = this.cssWidth;
    const height = this.cssHeight;
    if (width <= 0 || height <= 0) return;

    const ctx = this.ctx;
    ctx.clearRect(0, 0, width, height);

    const targetPitch = frame?.isPresent ? clamp01(frame.pitchNorm) : 0;
    const targetPace = frame?.isPresent ? clamp01(frame.paceNorm) : 0;
    const targetTone = frame?.isPresent ? clamp01(frame.toneNorm) : 0.35;

    this.smoothPitch = lerp(this.smoothPitch, targetPitch, 0.25);
    this.smoothPace = lerp(this.smoothPace, targetPace, 0.22);
    this.smoothTone = lerp(this.smoothTone, targetTone, 0.25);

    if (frame?.isPresent && frame.landmarks.length >= 21) {
      const transform = this.computeCoverTransform(width, height);
      const handsToDraw = [frame, ...(frame.secondaryHands ?? [])];
      handsToDraw.forEach((handFrame, index) => {
        if (!handFrame.isPresent || handFrame.landmarks.length < 21) return;
        const isSecondary = index > 0;
        this.drawSkeleton(handFrame.landmarks, transform, handFrame.triggerActive, isSecondary);
        this.drawPinchIndicator(handFrame, transform);
        this.drawLandmarks(handFrame.landmarks, transform, handFrame, isSecondary);
        if (options?.showCursor) {
          this.drawStrikeReticle(handFrame.landmarks[8], transform, isSecondary);
        }
      });
    }

    if (options?.showCursor && options?.airPointers && options.airPointers.length > 0) {
      this.drawAirPointers(options.airPointers);
    }

    if (options?.radialPointer) {
      this.drawRadialCursor(options.radialPointer);
    }

    if (options?.showHudBars ?? false) {
      this.drawOverlayHudBars(width, height, audioStatus);
    }
  }

  public destroy(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.clear();
  }

  private syncDimensions(): void {
    const rect = this.canvas.getBoundingClientRect();
    const nextWidth = Math.max(1, Math.round(rect.width));
    const nextHeight = Math.max(1, Math.round(rect.height));
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2);

    if (
      nextWidth !== this.cssWidth ||
      nextHeight !== this.cssHeight ||
      nextDpr !== this.dpr
    ) {
      this.cssWidth = nextWidth;
      this.cssHeight = nextHeight;
      this.dpr = nextDpr;
      this.canvas.width = Math.round(nextWidth * nextDpr);
      this.canvas.height = Math.round(nextHeight * nextDpr);
      this.ctx.setTransform(nextDpr, 0, 0, nextDpr, 0, 0);
    }
  }

  private computeCoverTransform(width: number, height: number): CoverTransform {
    const vw = this.video.videoWidth;
    const vh = this.video.videoHeight;

    if (!vw || !vh) {
      return {
        offsetX: 0,
        offsetY: 0,
        drawWidth: width,
        drawHeight: height
      };
    }

    const scale = Math.max(width / vw, height / vh);
    const drawWidth = vw * scale;
    const drawHeight = vh * scale;
    return {
      offsetX: (width - drawWidth) / 2,
      offsetY: (height - drawHeight) / 2,
      drawWidth,
      drawHeight
    };
  }

  private projectPoint(point: Point3D, transform: CoverTransform): { x: number; y: number } {
    const nx = this.mirrored ? 1 - point.x : point.x;
    const ny = point.y;
    return {
      x: transform.offsetX + nx * transform.drawWidth,
      y: transform.offsetY + ny * transform.drawHeight
    };
  }

  private drawSkeleton(
    landmarks: Point3D[],
    transform: CoverTransform,
    triggerActive: boolean,
    isSecondary = false
  ): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = triggerActive ? 4 : 3;
    ctx.strokeStyle = triggerActive
      ? 'rgba(16, 185, 129, 0.95)'
      : isSecondary
        ? 'rgba(168, 85, 247, 0.9)'
        : 'rgba(34, 211, 238, 0.9)';
    ctx.shadowColor = triggerActive
      ? 'rgba(16, 185, 129, 0.45)'
      : isSecondary
        ? 'rgba(168, 85, 247, 0.35)'
        : 'rgba(34, 211, 238, 0.35)';
    ctx.shadowBlur = 8;

    ctx.beginPath();
    for (const [startIdx, endIdx] of HAND_CONNECTIONS) {
      const a = landmarks[startIdx];
      const b = landmarks[endIdx];
      if (!a || !b) continue;
      const pa = this.projectPoint(a, transform);
      const pb = this.projectPoint(b, transform);
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawPinchIndicator(frame: GestureFrame, transform: CoverTransform): void {
    const thumb = frame.landmarks[4];
    if (!thumb) return;

    const targetIndex =
      frame.activeFingerIndex !== 0
        ? PINCH_TARGET_LANDMARKS[frame.activeFingerIndex]
        : 8;
    const finger = frame.landmarks[targetIndex];
    if (!finger) return;

    const pThumb = this.projectPoint(thumb, transform);
    const pFinger = this.projectPoint(finger, transform);
    const midX = (pThumb.x + pFinger.x) / 2;
    const midY = (pThumb.y + pFinger.y) / 2;
    const dist = Math.hypot(pFinger.x - pThumb.x, pFinger.y - pThumb.y);

    const ctx = this.ctx;
    ctx.save();

    ctx.beginPath();
    ctx.moveTo(pThumb.x, pThumb.y);
    ctx.lineTo(pFinger.x, pFinger.y);
    ctx.lineWidth = frame.triggerActive ? 3 : 1.5;
    ctx.strokeStyle = frame.triggerActive
      ? 'rgba(16, 185, 129, 0.95)'
      : 'rgba(245, 158, 11, 0.55)';
    ctx.stroke();

    const ringRadius = frame.triggerActive ? 18 : Math.max(10, Math.min(26, dist * 0.45));
    ctx.beginPath();
    ctx.arc(midX, midY, ringRadius, 0, Math.PI * 2);
    ctx.lineWidth = frame.triggerActive ? 3 : 1.6;
    ctx.strokeStyle = frame.triggerActive
      ? '#10b981'
      : 'rgba(245, 158, 11, 0.65)';
    if (frame.triggerActive) {
      ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
      ctx.fill();
      ctx.shadowColor = '#10b981';
      ctx.shadowBlur = 14;
    }
    ctx.stroke();

    ctx.restore();
  }

  private drawLandmarks(
    landmarks: Point3D[],
    transform: CoverTransform,
    frame: GestureFrame,
    isSecondary = false
  ): void {
    const ctx = this.ctx;
    const activeTargetIdx =
      frame.activeFingerIndex !== 0
        ? PINCH_TARGET_LANDMARKS[frame.activeFingerIndex]
        : -1;

    ctx.save();
    for (let i = 0; i < landmarks.length; i += 1) {
      const lm = landmarks[i];
      if (!lm) continue;
      const pt = this.projectPoint(lm, transform);
      const isTip = FINGERTIP_INDICES.has(i);
      const isWrist = i === 0;
      const isActivePinchTip =
        frame.triggerActive && (i === 4 || i === activeTargetIdx);

      const radius = isActivePinchTip ? 7 : isTip || isWrist ? 5 : 3.2;

      ctx.beginPath();
      ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      if (isActivePinchTip) {
        ctx.fillStyle = '#10b981';
      } else if (isTip) {
        ctx.fillStyle = isSecondary ? '#f59e0b' : '#a855f7';
      } else if (isWrist) {
        ctx.fillStyle = isSecondary ? '#a855f7' : '#22d3ee';
      } else {
        ctx.fillStyle = '#e2e8f0';
      }
      ctx.fill();

      if (isTip || isActivePinchTip) {
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(10, 12, 18, 0.9)';
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawStrikeReticle(
    tip: Point3D | undefined,
    transform: CoverTransform,
    isSecondary: boolean
  ): void {
    if (!tip) return;
    const pt = this.projectPoint(tip, transform);
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 13, 0, Math.PI * 2);
    ctx.strokeStyle = isSecondary ? '#f59e0b' : '#22d3ee';
    ctx.lineWidth = 2.5;
    ctx.shadowColor = isSecondary ? '#f59e0b' : '#22d3ee';
    ctx.shadowBlur = 12;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();
  }

  private drawRadialCursor(pointer: RadialPointerState): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.arc(pointer.x, pointer.y, 16, 0, Math.PI * 2);
    ctx.strokeStyle = pointer.hoveredId ? '#22d3ee' : 'rgba(255, 255, 255, 0.7)';
    ctx.lineWidth = 3;
    ctx.shadowColor = '#22d3ee';
    ctx.shadowBlur = 14;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(pointer.x, pointer.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();
  }

  private drawAirPointers(pointers: AirPointerRenderState[]): void {
    const ctx = this.ctx;
    ctx.save();

    for (const pointer of pointers) {
      if (!pointer.hoveredTileId) continue;

      // Outer glow ring
      ctx.beginPath();
      ctx.arc(pointer.x, pointer.y, 18, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.4)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Dwell progress arc
      if (pointer.progress > 0) {
        const startAngle = -Math.PI / 2;
        const endAngle = startAngle + pointer.progress * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(pointer.x, pointer.y, 18, startAngle, endAngle);
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 3.5;
        ctx.lineCap = 'round';
        ctx.shadowColor = '#22d3ee';
        ctx.shadowBlur = 12;
        ctx.stroke();
      }

      // Inner cursor dot
      ctx.beginPath();
      ctx.arc(pointer.x, pointer.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }

    ctx.restore();
  }

  private drawOverlayHudBars(
    width: number,
    height: number,
    audioStatus: AudioStatus
  ): void {
    const ctx = this.ctx;
    const pad = 12;
    const panelWidth = Math.min(240, width - pad * 2);
    const panelHeight = 62;
    const x = pad;
    const y = height - panelHeight - pad;

    if (panelWidth < 130 || y < 56) return;

    ctx.save();
    ctx.fillStyle = 'rgba(10, 12, 18, 0.68)';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1;
    this.roundRect(ctx, x, y, panelWidth, panelHeight, 10);
    ctx.fill();
    ctx.stroke();

    const rows = [
      {
        label: 'PITCH',
        value: audioStatus.currentNoteLabel || '--',
        norm: this.smoothPitch,
        color: '#22d3ee'
      },
      {
        label: 'PACE',
        value: `${Math.round(audioStatus.bpm)}`,
        norm: this.smoothPace,
        color: '#a855f7'
      },
      {
        label: 'TONE',
        value: `${Math.round(audioStatus.cutoffHz)}Hz`,
        norm: this.smoothTone,
        color: '#f59e0b'
      }
    ];

    const labelW = 42;
    const valueW = 54;
    const barX = x + 10 + labelW;
    const barW = Math.max(30, panelWidth - 20 - labelW - valueW);

    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'middle';

    rows.forEach((row, idx) => {
      const rowY = y + 14 + idx * 17;
      ctx.fillStyle = 'rgba(203, 213, 225, 0.9)';
      ctx.textAlign = 'left';
      ctx.fillText(row.label, x + 10, rowY);

      ctx.fillStyle = 'rgba(148, 163, 184, 0.2)';
      this.roundRect(ctx, barX, rowY - 3, barW, 6, 3);
      ctx.fill();

      ctx.fillStyle = row.color;
      this.roundRect(ctx, barX, rowY - 3, Math.max(4, barW * clamp01(row.norm)), 6, 3);
      ctx.fill();

      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'right';
      ctx.fillText(row.value, x + panelWidth - 10, rowY);
    });

    ctx.restore();
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }
}
