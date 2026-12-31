export interface TouchPadState {
  pitchNorm: number;
  paceNorm: number;
  toneNorm: number;
  active: boolean;
}

export interface TouchPadOptions {
  container: HTMLElement;
  canvas: HTMLCanvasElement;
  onChange: (state: TouchPadState) => void;
  onFirstInteract?: () => void | Promise<void>;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export class TouchPad {
  private readonly container: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly onChange: (state: TouchPadState) => void;
  private readonly onFirstInteract?: () => void | Promise<void>;

  private activePointerId: number | null = null;
  private isKeyboardActive = false;
  private pitchNorm = 0.5;
  private toneNorm = 0.5;
  private paceNorm = 0.2;
  private lastX = 0;
  private lastY = 0;
  private lastMoveTimeMs = 0;
  private decayRafId: number | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private cssWidth = 0;
  private cssHeight = 0;

  constructor(options: TouchPadOptions) {
    this.container = options.container;
    this.canvas = options.canvas;
    this.onChange = options.onChange;
    this.onFirstInteract = options.onFirstInteract;

    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas context for TouchPad.');
    }
    this.ctx = ctx;

    this.syncDimensions();
    this.draw();
    this.bindEvents();
  }

  public isActive(): boolean {
    return this.activePointerId !== null || this.isKeyboardActive;
  }

  public getState(): TouchPadState {
    return {
      pitchNorm: this.pitchNorm,
      paceNorm: this.paceNorm,
      toneNorm: this.toneNorm,
      active: this.isActive()
    };
  }

  public destroy(): void {
    this.stopDecayLoop();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.container.removeEventListener('pointerdown', this.handlePointerDown);
    this.container.removeEventListener('pointermove', this.handlePointerMove);
    this.container.removeEventListener('pointerup', this.handlePointerUp);
    this.container.removeEventListener('pointercancel', this.handlePointerUp);
    this.container.removeEventListener('keydown', this.handleKeyDown);
    this.container.removeEventListener('keyup', this.handleKeyUp);
    this.container.removeEventListener('blur', this.handleBlur);
  }

  private bindEvents(): void {
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.syncDimensions();
        this.draw();
      });
      this.resizeObserver.observe(this.container);
    }

    this.container.addEventListener('pointerdown', this.handlePointerDown);
    this.container.addEventListener('pointermove', this.handlePointerMove);
    this.container.addEventListener('pointerup', this.handlePointerUp);
    this.container.addEventListener('pointercancel', this.handlePointerUp);
    this.container.addEventListener('keydown', this.handleKeyDown);
    this.container.addEventListener('keyup', this.handleKeyUp);
    this.container.addEventListener('blur', this.handleBlur);
  }

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    event.preventDefault();

    void this.onFirstInteract?.();

    this.activePointerId = event.pointerId;
    try {
      this.container.setPointerCapture(event.pointerId);
    } catch {
      // Ignore if pointer capture is unsupported
    }

    this.container.classList.add('is-active');
    this.lastX = event.clientX;
    this.lastY = event.clientY;
    this.lastMoveTimeMs = performance.now();
    this.paceNorm = 0.25;

    this.updateCoordinatesFromPointer(event.clientX, event.clientY);
    this.startDecayLoop();
    this.emit();
    this.draw();
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (this.activePointerId !== event.pointerId) return;
    event.preventDefault();

    const now = performance.now();
    const dtSec = Math.max(0.008, (now - this.lastMoveTimeMs) / 1000);
    const dx = event.clientX - this.lastX;
    const dy = event.clientY - this.lastY;
    const speedPxPerSec = Math.hypot(dx, dy) / dtSec;
    const targetPace = clamp01(speedPxPerSec / 900);

    this.paceNorm = this.paceNorm * 0.65 + targetPace * 0.35;
    this.lastX = event.clientX;
    this.lastY = event.clientY;
    this.lastMoveTimeMs = now;

    this.updateCoordinatesFromPointer(event.clientX, event.clientY);
    this.emit();
    this.draw();
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    if (this.activePointerId !== event.pointerId) return;

    try {
      if (this.container.hasPointerCapture(event.pointerId)) {
        this.container.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore release errors
    }

    this.activePointerId = null;
    if (!this.isKeyboardActive) {
      this.container.classList.remove('is-active');
      this.stopDecayLoop();
    }
    this.emit();
    this.draw();
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    const step = event.shiftKey ? 0.1 : 0.04;
    let handled = true;

    switch (event.key) {
      case ' ':
      case 'Enter':
        if (!this.isKeyboardActive) {
          void this.onFirstInteract?.();
          this.isKeyboardActive = true;
          this.paceNorm = 0.35;
          this.container.classList.add('is-active');
        }
        break;
      case 'ArrowUp':
        this.pitchNorm = clamp01(this.pitchNorm + step);
        this.paceNorm = clamp01(this.paceNorm + 0.15);
        break;
      case 'ArrowDown':
        this.pitchNorm = clamp01(this.pitchNorm - step);
        this.paceNorm = clamp01(this.paceNorm + 0.15);
        break;
      case 'ArrowRight':
        this.toneNorm = clamp01(this.toneNorm + step);
        this.paceNorm = clamp01(this.paceNorm + 0.15);
        break;
      case 'ArrowLeft':
        this.toneNorm = clamp01(this.toneNorm - step);
        this.paceNorm = clamp01(this.paceNorm + 0.15);
        break;
      default:
        handled = false;
    }

    if (handled) {
      event.preventDefault();
      this.emit();
      this.draw();
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      this.isKeyboardActive = false;
      if (this.activePointerId === null) {
        this.container.classList.remove('is-active');
      }
      this.emit();
      this.draw();
    }
  };

  private readonly handleBlur = (): void => {
    if (this.isKeyboardActive || this.activePointerId !== null) {
      this.isKeyboardActive = false;
      this.activePointerId = null;
      this.container.classList.remove('is-active');
      this.stopDecayLoop();
      this.emit();
      this.draw();
    }
  };

  private updateCoordinatesFromPointer(clientX: number, clientY: number): void {
    const rect = this.container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    this.toneNorm = clamp01((clientX - rect.left) / rect.width);
    this.pitchNorm = clamp01(1 - (clientY - rect.top) / rect.height);
  }

  private startDecayLoop(): void {
    if (this.decayRafId !== null) return;
    const tick = () => {
      if (!this.isActive()) {
        this.decayRafId = null;
        return;
      }
      const idleMs = performance.now() - this.lastMoveTimeMs;
      if (idleMs > 90 && this.paceNorm > 0.12) {
        this.paceNorm = Math.max(0.12, this.paceNorm * 0.94);
        this.emit();
        this.draw();
      }
      this.decayRafId = requestAnimationFrame(tick);
    };
    this.decayRafId = requestAnimationFrame(tick);
  }

  private stopDecayLoop(): void {
    if (this.decayRafId !== null) {
      cancelAnimationFrame(this.decayRafId);
      this.decayRafId = null;
    }
  }

  private emit(): void {
    this.onChange(this.getState());
  }

  private syncDimensions(): void {
    const rect = this.container.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.cssWidth = width;
    this.cssHeight = height;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private draw(): void {
    const w = this.cssWidth;
    const h = this.cssHeight;
    if (w <= 0 || h <= 0) return;

    const ctx = this.ctx;
    ctx.clearRect(0, 0, w, h);

    // Subtle studio grid
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
    ctx.lineWidth = 1;
    const cols = 6;
    const rows = 4;
    for (let i = 1; i < cols; i += 1) {
      const gx = (w / cols) * i;
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
      ctx.stroke();
    }
    for (let j = 1; j < rows; j += 1) {
      const gy = (h / rows) * j;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }

    const px = this.toneNorm * w;
    const py = (1 - this.pitchNorm) * h;
    const active = this.isActive();

    // Crosshairs
    ctx.strokeStyle = active
      ? 'rgba(34, 211, 238, 0.45)'
      : 'rgba(148, 163, 184, 0.18)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, h);
    ctx.moveTo(0, py);
    ctx.lineTo(w, py);
    ctx.stroke();
    ctx.setLineDash([]);

    // Glow orb
    const radius = active ? 22 + this.paceNorm * 14 : 14;
    const grad = ctx.createRadialGradient(px, py, 2, px, py, radius * 1.8);
    grad.addColorStop(
      0,
      active ? 'rgba(34, 211, 238, 0.95)' : 'rgba(148, 163, 184, 0.55)'
    );
    grad.addColorStop(
      0.5,
      active ? 'rgba(168, 85, 247, 0.35)' : 'rgba(99, 102, 241, 0.14)'
    );
    grad.addColorStop(1, 'rgba(10, 12, 18, 0)');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(px, py, radius * 1.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(px, py, active ? 7 : 5, 0, Math.PI * 2);
    ctx.fillStyle = active ? '#22d3ee' : '#94a3b8';
    ctx.fill();
    ctx.restore();
  }
}
