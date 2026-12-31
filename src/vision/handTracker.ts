import {
  FilesetResolver,
  HandLandmarker,
  type HandLandmarkerResult,
} from '@mediapipe/tasks-vision';
import type {
  CameraFacingMode,
  GestureFrame,
  Handedness,
  Point3D,
} from '../shared/contracts';
import {
  createEmptyGestureFrame,
  createInitialExtractorState,
  extractGestureFeatures,
  type ExtractorState,
} from './gestureExtractor';

export const DEFAULT_WASM_BASE_PATH = './mediapipe/wasm';
export const DEFAULT_HAND_MODEL_PATH = './mediapipe/models/hand_landmarker.task';

export type TrackerStatus = 'idle' | 'initializing' | 'running' | 'error';

export interface HandTrackerOptions {
  videoElement: HTMLVideoElement;
  facingMode?: CameraFacingMode;
  onFrame: (frame: GestureFrame) => void;
  onError?: (error: Error) => void;
  onStatusChange?: (status: TrackerStatus) => void;
  wasmBasePath?: string;
  modelAssetPath?: string;
}

function normalizeHandedness(raw?: string): Handedness {
  if (raw === 'Left' || raw === 'Right') return raw;
  return 'Unknown';
}

function extractResultHandednessAt(result: HandLandmarkerResult, index: number): Handedness {
  const category =
    result.handedness?.[index]?.[0]?.categoryName ??
    result.handednesses?.[index]?.[0]?.categoryName;
  return normalizeHandedness(category);
}

/**
 * Convert browser MediaDevices / MediaPipe failures into clear user-facing errors.
 */
export function describeCameraError(err: unknown): Error {
  if (err instanceof DOMException) {
    switch (err.name) {
      case 'NotAllowedError':
      case 'PermissionDeniedError':
        return new Error(
          'Camera permission was denied. Allow camera access in your browser or device settings and try again.'
        );
      case 'NotFoundError':
      case 'DevicesNotFoundError':
        return new Error(
          'No camera was detected on this device. Connect a camera and try again.'
        );
      case 'NotReadableError':
      case 'TrackStartError':
        return new Error(
          'Camera is unavailable because another application is using it or hardware initialization failed.'
        );
      case 'OverconstrainedError':
        return new Error(
          'The requested camera facing mode or resolution is not supported by this device.'
        );
      case 'SecurityError':
        return new Error(
          'Camera access is blocked in an insecure context. Use HTTPS or localhost.'
        );
      default:
        return new Error(err.message || `Camera error (${err.name}).`);
    }
  }

  if (err instanceof Error) {
    return err;
  }

  return new Error('Unable to start camera hand tracking.');
}

function configureMobileVideoElement(video: HTMLVideoElement): void {
  video.playsInline = true;
  video.muted = true;
  video.autoplay = true;
  video.setAttribute('playsinline', 'true');
  video.setAttribute('webkit-playsinline', 'true');
  video.setAttribute('muted', 'true');
}

function stopMediaStream(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

async function openCameraStream(facingMode: CameraFacingMode): Promise<MediaStream> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error(
      'Camera API is unavailable. Ensure you are running on HTTPS, localhost, or a supported native shell.'
    );
  }

  try {
    return await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: facingMode },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'OverconstrainedError') {
      return await navigator.mediaDevices.getUserMedia({
        video: { facingMode },
        audio: false,
      });
    }
    throw err;
  }
}

async function waitForVideoReady(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0) {
    await video.play().catch(() => undefined);
    return;
  }

  await new Promise<void>((resolve, reject) => {
    const onLoadedData = (): void => {
      cleanup();
      resolve();
    };
    const onError = (): void => {
      cleanup();
      reject(new Error('Failed to load camera video stream.'));
    };
    const cleanup = (): void => {
      video.removeEventListener('loadeddata', onLoadedData);
      video.removeEventListener('error', onError);
    };

    video.addEventListener('loadeddata', onLoadedData, { once: true });
    video.addEventListener('error', onError, { once: true });
  });

  await video.play();
}

/**
 * Offline-capable MediaPipe HandLandmarker camera tracker.
 * Loads local WASM and model assets and emits smoothed `GestureFrame` updates via rAF.
 */
export class HandTracker {
  private readonly videoElement: HTMLVideoElement;
  private readonly onFrame: (frame: GestureFrame) => void;
  private readonly onError?: (error: Error) => void;
  private readonly onStatusChange?: (status: TrackerStatus) => void;
  private readonly wasmBasePath: string;
  private readonly modelAssetPath: string;

  private facingMode: CameraFacingMode;
  private status: TrackerStatus = 'idle';
  private landmarker: HandLandmarker | null = null;
  private landmarkerInitPromise: Promise<HandLandmarker> | null = null;
  private stream: MediaStream | null = null;
  private rafId: number | null = null;
  private runToken = 0;
  private lastVideoTime = -1;
  private lastRunPerfMs = 0;
  private lastInferenceTimestampMs = 0;
  private extractorStates = new Map<string, ExtractorState>();

  constructor(options: HandTrackerOptions) {
    this.videoElement = options.videoElement;
    this.facingMode = options.facingMode ?? 'user';
    this.onFrame = options.onFrame;
    this.onError = options.onError;
    this.onStatusChange = options.onStatusChange;
    this.wasmBasePath = options.wasmBasePath ?? DEFAULT_WASM_BASE_PATH;
    this.modelAssetPath = options.modelAssetPath ?? DEFAULT_HAND_MODEL_PATH;

    configureMobileVideoElement(this.videoElement);
  }

  getStatus(): TrackerStatus {
    return this.status;
  }

  getFacingMode(): CameraFacingMode {
    return this.facingMode;
  }

  isRunning(): boolean {
    return this.status === 'running';
  }

  /**
   * Initialize camera capture and MediaPipe HandLandmarker, then start tracking frames.
   */
  async start(facingMode?: CameraFacingMode): Promise<void> {
    if (facingMode) {
      this.facingMode = facingMode;
    }
    if (this.status === 'running' || this.status === 'initializing') {
      return;
    }

    const token = ++this.runToken;
    this.setStatus('initializing');

    try {
      configureMobileVideoElement(this.videoElement);

      const [landmarker, stream] = await Promise.all([
        this.ensureLandmarker(),
        openCameraStream(this.facingMode),
      ]);

      // Abort cleanly if stop() or dispose() ran while awaiting startup.
      if (token !== this.runToken) {
        stopMediaStream(stream);
        return;
      }

      this.landmarker = landmarker;
      this.stream = stream;
      this.videoElement.srcObject = stream;

      await waitForVideoReady(this.videoElement);

      if (token !== this.runToken) {
        this.stopStreamOnly();
        return;
      }

      this.extractorStates.clear();
      this.lastVideoTime = -1;
      this.lastRunPerfMs = 0;
      this.setStatus('running');
      this.scheduleNextFrame(token);
    } catch (err) {
      this.stopStreamOnly();
      const friendlyError = describeCameraError(err);
      this.setStatus('error');
      this.onError?.(friendlyError);
      throw friendlyError;
    }
  }

  /**
   * Stop camera capture and rAF inference while preserving the loaded MediaPipe model.
   */
  stop(): void {
    this.runToken += 1;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.stopStreamOnly();
    this.extractorStates.clear();
    this.lastVideoTime = -1;
    this.lastRunPerfMs = 0;

    if (this.status !== 'idle') {
      this.setStatus('idle');
      this.onFrame(createEmptyGestureFrame(performance.now()));
    }
  }

  /**
   * Switch between front ('user') and rear ('environment') cameras.
   * Restarts capture automatically if currently active.
   */
  async switchFacingMode(nextMode?: CameraFacingMode): Promise<CameraFacingMode> {
    const targetMode: CameraFacingMode =
      nextMode ?? (this.facingMode === 'user' ? 'environment' : 'user');

    if (targetMode === this.facingMode && this.status === 'running') {
      return this.facingMode;
    }

    const wasActive = this.status === 'running' || this.status === 'initializing';
    this.facingMode = targetMode;

    if (wasActive) {
      this.stop();
      await this.start();
    }

    return this.facingMode;
  }

  /**
   * Alias for `switchFacingMode` for callers expecting `switchCamera`.
   */
  async switchCamera(nextMode?: CameraFacingMode): Promise<CameraFacingMode> {
    return this.switchFacingMode(nextMode);
  }

  /**
   * Release camera tracks and close the MediaPipe HandLandmarker instance.
   */
  dispose(): void {
    this.stop();
    this.landmarker?.close();
    this.landmarker = null;
    this.landmarkerInitPromise = null;
  }

  private setStatus(status: TrackerStatus): void {
    this.status = status;
    this.onStatusChange?.(status);
  }

  private stopStreamOnly(): void {
    stopMediaStream(this.stream);
    this.stream = null;
    this.videoElement.srcObject = null;
  }

  private async ensureLandmarker(): Promise<HandLandmarker> {
    if (this.landmarker) return this.landmarker;
    if (this.landmarkerInitPromise) return this.landmarkerInitPromise;

    this.landmarkerInitPromise = (async () => {
      const vision = await FilesetResolver.forVisionTasks(this.wasmBasePath);

      try {
        return await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: this.modelAssetPath,
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.35,
          minHandPresenceConfidence: 0.35,
          minTrackingConfidence: 0.35,
        });
      } catch {
        // Fallback to CPU delegate when WebGL/GPU initialization fails on restricted devices.
        return await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: this.modelAssetPath,
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.35,
          minHandPresenceConfidence: 0.35,
          minTrackingConfidence: 0.35,
        });
      }
    })();

    try {
      const instance = await this.landmarkerInitPromise;
      this.landmarker = instance;
      return instance;
    } catch (err) {
      this.landmarkerInitPromise = null;
      const message =
        err instanceof Error ? err.message : 'Failed to load local hand tracking model.';
      throw new Error(`Hand tracking model failed to initialize: ${message}`);
    }
  }

  private scheduleNextFrame(token: number): void {
    this.rafId = requestAnimationFrame(() => {
      if (token !== this.runToken || this.status !== 'running') {
        return;
      }
      try {
        this.processVideoFrame();
      } catch (err) {
        // Never allow a transient frame or MediaPipe error to kill the tracking loop
        console.warn('[HandTracker] Frame processing error:', err);
      } finally {
        if (token === this.runToken && this.status === 'running') {
          this.scheduleNextFrame(token);
        }
      }
    });
  }

  private processVideoFrame(): void {
    if (
      !this.landmarker ||
      this.videoElement.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
      this.videoElement.videoWidth === 0 ||
      this.videoElement.videoHeight === 0
    ) {
      return;
    }

    if (this.videoElement.paused) {
      void this.videoElement.play().catch(() => undefined);
    }

    const activeTrack = this.stream?.getVideoTracks()[0];
    if (activeTrack && activeTrack.readyState === 'ended') {
      return;
    }

    const perfNow = performance.now();
    const videoTime = this.videoElement.currentTime;
    // Run on every new video frame, or at least ~30fps if a driver stalls currentTime
    if (videoTime === this.lastVideoTime && perfNow - this.lastRunPerfMs < 33) {
      return;
    }
    this.lastVideoTime = videoTime;
    this.lastRunPerfMs = perfNow;

    // MediaPipe VIDEO mode requires strictly increasing integer timestamps in ms.
    const nowMs = Math.max(Math.round(perfNow), this.lastInferenceTimestampMs + 1);
    this.lastInferenceTimestampMs = nowMs;

    const result = this.landmarker.detectForVideo(this.videoElement, nowMs);
    const allLandmarks = result.landmarks ?? [];

    if (allLandmarks.length === 0) {
      this.extractorStates.clear();
      this.onFrame(createEmptyGestureFrame(nowMs));
      return;
    }

    const activeKeys = new Set<string>();
    const extractedHands: GestureFrame[] = [];

    for (let i = 0; i < allLandmarks.length; i += 1) {
      const rawLandmarks = allLandmarks[i];
      if (!rawLandmarks || rawLandmarks.length < 21) continue;

      const landmarks: Point3D[] = rawLandmarks.map((pt) => ({
        x: pt.x,
        y: pt.y,
        z: pt.z ?? 0,
      }));

      const handedness = extractResultHandednessAt(result, i);
      const baseKey = handedness !== 'Unknown' ? handedness : `slot-${i}`;
      const stateKey = activeKeys.has(baseKey) ? `${baseKey}-${i}` : baseKey;
      activeKeys.add(stateKey);

      const prevState = this.extractorStates.get(stateKey) ?? createInitialExtractorState();
      const { frame, nextState } = extractGestureFeatures(
        landmarks,
        prevState,
        nowMs,
        handedness
      );
      this.extractorStates.set(stateKey, nextState);
      extractedHands.push(frame);
    }

    // Prune tracking state for hands that left the frame.
    for (const key of this.extractorStates.keys()) {
      if (!activeKeys.has(key)) {
        this.extractorStates.delete(key);
      }
    }

    if (extractedHands.length === 0) {
      this.onFrame(createEmptyGestureFrame(nowMs));
      return;
    }

    // Prefer a currently pinching hand as primary, otherwise keep index 0.
    const primaryIdx = Math.max(
      0,
      extractedHands.findIndex((hand) => hand.triggerActive)
    );
    const primaryHand = extractedHands[primaryIdx];
    const secondaryHands = extractedHands.filter((_, idx) => idx !== primaryIdx);

    this.onFrame(
      secondaryHands.length > 0
        ? { ...primaryHand, secondaryHands }
        : primaryHand
    );
  }
}
