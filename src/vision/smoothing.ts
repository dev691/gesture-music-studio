import type { Point3D } from '../shared/contracts';

const DEFAULT_REFERENCE_FPS = 60;
const DEFAULT_ALPHA = 0.45;

/**
 * Clamp a numeric value into [min, max].
 */
export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Compute a frame-rate-independent Exponential Moving Average (EMA) smoothing factor.
 *
 * When `dtMs` matches one frame at `referenceFps` (default 60 Hz), the returned
 * alpha equals `baseAlpha`. At lower frame rates (larger `dtMs`), alpha grows as
 * `1 - (1 - baseAlpha)^(dtMs / refDtMs)` so step response over wall-clock time
 * stays consistent across 30 FPS mobile and 60–120 FPS desktop cameras.
 */
export function computeAdaptiveAlpha(
  baseAlpha: number,
  dtMs?: number,
  referenceFps = DEFAULT_REFERENCE_FPS
): number {
  const alpha = clamp(baseAlpha, 0, 1);
  if (alpha === 0 || alpha === 1) return alpha;
  if (dtMs === undefined || !Number.isFinite(dtMs) || dtMs <= 0) {
    return alpha;
  }
  const refDtMs = 1000 / Math.max(1, referenceFps);
  const exponent = dtMs / refDtMs;
  return clamp(1 - Math.pow(1 - alpha, exponent), 0, 1);
}

/**
 * Apply frame-rate-independent EMA smoothing to a scalar value.
 */
export function smoothScalar(
  prev: number | undefined,
  next: number,
  alpha = DEFAULT_ALPHA,
  dtMs?: number
): number {
  if (prev === undefined || !Number.isFinite(prev)) {
    return next;
  }
  const effectiveAlpha = computeAdaptiveAlpha(alpha, dtMs);
  return prev + effectiveAlpha * (next - prev);
}

/**
 * Apply frame-rate-independent EMA smoothing to a single 3D landmark point.
 */
export function smoothPoint3D(
  prev: Point3D | undefined,
  next: Point3D,
  alpha = DEFAULT_ALPHA,
  dtMs?: number
): Point3D {
  if (prev === undefined) {
    return { x: next.x, y: next.y, z: next.z };
  }
  const effectiveAlpha = computeAdaptiveAlpha(alpha, dtMs);
  return {
    x: prev.x + effectiveAlpha * (next.x - prev.x),
    y: prev.y + effectiveAlpha * (next.y - prev.y),
    z: prev.z + effectiveAlpha * (next.z - prev.z),
  };
}

/**
 * Apply frame-rate-independent EMA smoothing across an array of 21 hand landmarks.
 * Returns a fresh array without mutating inputs.
 */
export function smoothLandmarks(
  prev: readonly Point3D[] | undefined,
  next: readonly Point3D[],
  alpha = DEFAULT_ALPHA,
  dtMs?: number
): Point3D[] {
  if (!prev || prev.length !== next.length) {
    return next.map((pt) => ({ x: pt.x, y: pt.y, z: pt.z }));
  }
  const effectiveAlpha = computeAdaptiveAlpha(alpha, dtMs);
  return next.map((pt, idx) => {
    const p = prev[idx];
    return {
      x: p.x + effectiveAlpha * (pt.x - p.x),
      y: p.y + effectiveAlpha * (pt.y - p.y),
      z: p.z + effectiveAlpha * (pt.z - p.z),
    };
  });
}
