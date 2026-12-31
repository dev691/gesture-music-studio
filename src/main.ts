import './styles.css';
import { SynthEngine } from './audio/synthEngine';
import type {
  AudioStatus,
  CameraFacingMode,
  GestureFrame,
  InstrumentPreset,
  PitchMode,
  ScaleName
} from './shared/contracts';
import { CanvasOverlay } from './ui/canvasOverlay';
import { TouchPad, type TouchPadState } from './ui/touchPad';
import { HandTracker } from './vision/handTracker';

const FINGER_NAMES: Record<GestureFrame['activeFingerIndex'], string> = {
  0: 'Pinch Ready',
  1: 'Index Pinch',
  2: 'Middle Pinch',
  3: 'Ring Pinch',
  4: 'Pinky Pinch'
};

function getRequiredElement<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing required DOM element #${id}`);
  }
  return el as T;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function formatErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  if (typeof err === 'string' && err.trim().length > 0) {
    return err;
  }
  return 'Camera access unavailable. You can still play using the Touch / Mouse Pad.';
}

function initStudio(): void {
  const videoEl = getRequiredElement<HTMLVideoElement>('camera-video');
  const canvasEl = getRequiredElement<HTMLCanvasElement>('gesture-canvas');
  const stagePlaceholderEl = getRequiredElement<HTMLDivElement>('stage-placeholder');
  const stageErrorEl = getRequiredElement<HTMLDivElement>('stage-error');

  const statusPillEl = getRequiredElement<HTMLSpanElement>('status-pill');
  const statusTextEl = getRequiredElement<HTMLSpanElement>('status-text');
  const toggleBtnEl = getRequiredElement<HTMLButtonElement>('toggle-studio-btn');
  const toggleLabelEl = getRequiredElement<HTMLSpanElement>('toggle-studio-label');
  const flipBtnEl = getRequiredElement<HTMLButtonElement>('flip-camera-btn');

  const noteBadgeEl = getRequiredElement<HTMLDivElement>('note-badge');
  const noteLabelEl = getRequiredElement<HTMLSpanElement>('note-label');
  const noteFreqEl = getRequiredElement<HTMLSpanElement>('note-freq');
  const fingerLabelEl = getRequiredElement<HTMLSpanElement>('finger-label');
  const handednessPillEl = getRequiredElement<HTMLDivElement>('handedness-pill');
  const handednessLabelEl = getRequiredElement<HTMLSpanElement>('handedness-label');

  const hudPitchValueEl = getRequiredElement<HTMLSpanElement>('hud-pitch-value');
  const hudPitchBarEl = getRequiredElement<HTMLDivElement>('hud-pitch-bar');
  const hudPaceValueEl = getRequiredElement<HTMLSpanElement>('hud-pace-value');
  const hudPaceBarEl = getRequiredElement<HTMLDivElement>('hud-pace-bar');
  const hudToneValueEl = getRequiredElement<HTMLSpanElement>('hud-tone-value');
  const hudToneBarEl = getRequiredElement<HTMLDivElement>('hud-tone-bar');

  const presetSelectEl = getRequiredElement<HTMLSelectElement>('preset-select');
  const scaleSelectEl = getRequiredElement<HTMLSelectElement>('scale-select');
  const facingSelectEl = getRequiredElement<HTMLSelectElement>('facing-select');
  const arpToggleEl = getRequiredElement<HTMLInputElement>('arp-toggle');
  const pitchModeBtns = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-pitch-mode]')
  );

  const touchPadEl = getRequiredElement<HTMLDivElement>('touch-pad');
  const touchPadCanvasEl = getRequiredElement<HTMLCanvasElement>('touch-pad-canvas');

  const synth = new SynthEngine();
  let facingMode: CameraFacingMode = 'user';
  let isCameraRunning = false;
  let isToggling = false;
  let latestFrame: GestureFrame | null = null;
  let latestTouchState: TouchPadState = {
    pitchNorm: 0.5,
    paceNorm: 0.2,
    toneNorm: 0.5,
    active: false
  };

  const overlay = new CanvasOverlay({
    canvas: canvasEl,
    video: videoEl,
    mirrored: facingMode === 'user'
  });

  function setStatus(
    state: 'idle' | 'ready' | 'live' | 'manual' | 'error',
    label: string
  ): void {
    statusPillEl.dataset.state = state;
    statusTextEl.textContent = label;
  }

  function showStageError(message: string | null): void {
    if (!message) {
      stageErrorEl.hidden = true;
      stageErrorEl.textContent = '';
      return;
    }
    stageErrorEl.hidden = false;
    stageErrorEl.textContent = message;
  }

  function applyMirroring(mode: CameraFacingMode): void {
    const mirrored = mode === 'user';
    videoEl.classList.toggle('is-mirrored', mirrored);
    overlay.setMirrored(mirrored);
  }

  function updateHud(
    status: AudioStatus,
    pitchNorm: number,
    paceNorm: number,
    toneNorm: number,
    fingerText: string
  ): void {
    noteBadgeEl.dataset.playing = status.isPlaying ? 'true' : 'false';
    noteLabelEl.textContent = status.currentNoteLabel || '--';
    noteFreqEl.textContent = `${Math.round(status.frequencyHz || 0)} Hz`;
    fingerLabelEl.textContent = fingerText;

    const pitchDisplay =
      status.currentNoteLabel && status.currentNoteLabel !== '--'
        ? `${status.currentNoteLabel} (${Math.round(status.frequencyHz)} Hz)`
        : `${Math.round(clamp01(pitchNorm) * 100)}%`;

    hudPitchValueEl.textContent = pitchDisplay;
    hudPitchBarEl.style.width = `${Math.round(clamp01(pitchNorm) * 100)}%`;

    hudPaceValueEl.textContent = `${Math.round(status.bpm)} BPM`;
    hudPaceBarEl.style.width = `${Math.round(clamp01(paceNorm) * 100)}%`;

    hudToneValueEl.textContent = `${Math.round(status.cutoffHz)} Hz`;
    hudToneBarEl.style.width = `${Math.round(clamp01(toneNorm) * 100)}%`;
  }

  function syncUiFromFrame(frame: GestureFrame): void {
    latestFrame = frame;

    if (!latestTouchState.active) {
      synth.updateFromGesture(frame);
    }

    const audioStatus = synth.getStatus();
    overlay.render(frame, audioStatus, { showHudBars: true });

    if (frame.isPresent) {
      handednessPillEl.hidden = false;
      handednessLabelEl.textContent = `${frame.handedness} Hand`;
      setStatus(
        frame.triggerActive ? 'live' : 'ready',
        frame.triggerActive ? 'Playing Gesture' : 'Hand Tracked'
      );
      const fingerText = frame.triggerActive
        ? FINGER_NAMES[frame.activeFingerIndex]
        : 'Open Hand';
      updateHud(
        audioStatus,
        frame.pitchNorm,
        frame.paceNorm,
        frame.toneNorm,
        fingerText
      );
    } else {
      handednessPillEl.hidden = true;
      if (!latestTouchState.active) {
        setStatus('ready', isCameraRunning ? 'Scanning Hand' : 'Standby');
        updateHud(audioStatus, 0, 0, 0.35, 'Show Hand');
      }
    }
  }

  const tracker = new HandTracker({
    videoElement: videoEl,
    onFrame: syncUiFromFrame,
    onError: (err) => {
      showStageError(formatErrorMessage(err));
      setStatus('error', 'Camera Error');
    }
  });

  const touchPad = new TouchPad({
    container: touchPadEl,
    canvas: touchPadCanvasEl,
    onFirstInteract: async () => {
      await synth.unlockAudio();
    },
    onChange: (state) => {
      latestTouchState = state;
      synth.triggerManualNote(
        state.pitchNorm,
        state.paceNorm,
        state.toneNorm,
        state.active
      );
      const audioStatus = synth.getStatus();
      if (state.active) {
        setStatus('manual', 'Manual Touch Pad');
        updateHud(
          audioStatus,
          state.pitchNorm,
          state.paceNorm,
          state.toneNorm,
          'Touch Pad'
        );
      } else if (!isCameraRunning) {
        setStatus(audioStatus.isAudioReady ? 'ready' : 'idle', audioStatus.isAudioReady ? 'Audio Ready' : 'Standby');
        updateHud(audioStatus, state.pitchNorm, 0, state.toneNorm, 'Pad Released');
      }
    }
  });

  async function startStudio(): Promise<void> {
    if (isToggling || isCameraRunning) return;
    isToggling = true;
    toggleBtnEl.disabled = true;
    toggleLabelEl.textContent = 'Starting...';
    showStageError(null);

    try {
      await synth.unlockAudio();
      applyMirroring(facingMode);
      await tracker.start(facingMode);

      isCameraRunning = true;
      stagePlaceholderEl.classList.add('is-hidden');
      toggleBtnEl.classList.add('is-active');
      toggleBtnEl.setAttribute('aria-pressed', 'true');
      toggleLabelEl.textContent = 'Stop Camera + Audio';
      setStatus('ready', 'Scanning Hand');
    } catch (err) {
      isCameraRunning = false;
      stagePlaceholderEl.classList.remove('is-hidden');
      toggleBtnEl.classList.remove('is-active');
      toggleBtnEl.setAttribute('aria-pressed', 'false');
      toggleLabelEl.textContent = 'Start Camera + Audio';
      showStageError(
        `${formatErrorMessage(err)} Audio is ready — use the Touch / Mouse Play Pad below.`
      );
      setStatus('error', 'Camera Unavailable');
    } finally {
      toggleBtnEl.disabled = false;
      isToggling = false;
    }
  }

  function stopStudio(): void {
    tracker.stop();
    synth.releaseAll();
    overlay.clear();

    isCameraRunning = false;
    latestFrame = null;
    handednessPillEl.hidden = true;
    stagePlaceholderEl.classList.remove('is-hidden');
    toggleBtnEl.classList.remove('is-active');
    toggleBtnEl.setAttribute('aria-pressed', 'false');
    toggleLabelEl.textContent = 'Start Camera + Audio';

    const status = synth.getStatus();
    setStatus(status.isAudioReady ? 'ready' : 'idle', status.isAudioReady ? 'Audio Ready' : 'Standby');
    updateHud(status, 0, 0, 0.35, 'Pinch Ready');
  }

  async function setCameraFacingMode(nextMode: CameraFacingMode): Promise<void> {
    if (facingMode === nextMode) return;
    facingMode = nextMode;
    facingSelectEl.value = nextMode;
    applyMirroring(nextMode);

    if (isCameraRunning) {
      flipBtnEl.disabled = true;
      try {
        await tracker.switchCamera(nextMode);
        showStageError(null);
      } catch (err) {
        showStageError(formatErrorMessage(err));
      } finally {
        flipBtnEl.disabled = false;
      }
    }
  }

  // Header Controls
  toggleBtnEl.addEventListener('click', () => {
    if (isCameraRunning) {
      stopStudio();
    } else {
      void startStudio();
    }
  });

  flipBtnEl.addEventListener('click', () => {
    const nextMode: CameraFacingMode =
      facingMode === 'user' ? 'environment' : 'user';
    void setCameraFacingMode(nextMode);
  });

  facingSelectEl.addEventListener('change', () => {
    const selected = facingSelectEl.value as CameraFacingMode;
    void setCameraFacingMode(selected);
  });

  // Synth Rack Controls
  presetSelectEl.addEventListener('change', () => {
    synth.setConfig({ preset: presetSelectEl.value as InstrumentPreset });
  });

  scaleSelectEl.addEventListener('change', () => {
    synth.setConfig({ scale: scaleSelectEl.value as ScaleName });
  });

  arpToggleEl.addEventListener('change', () => {
    synth.setConfig({ arpeggioPulse: arpToggleEl.checked });
  });

  for (const btn of pitchModeBtns) {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.pitchMode as PitchMode;
      synth.setConfig({ pitchMode: mode });
      for (const other of pitchModeBtns) {
        const active = other === btn;
        other.classList.toggle('is-active', active);
        other.setAttribute('aria-checked', active ? 'true' : 'false');
      }
    });
  }

  // Initial Config Sync
  synth.setConfig({
    preset: presetSelectEl.value as InstrumentPreset,
    scale: scaleSelectEl.value as ScaleName,
    pitchMode: 'quantized',
    arpeggioPulse: arpToggleEl.checked
  });
  updateHud(synth.getStatus(), 0, 0, 0.35, 'Pinch Ready');

  // Keep canvas overlay responsive even when only TouchPad is playing
  let hudRafId: number | null = null;
  const syncLoop = () => {
    if (latestTouchState.active && !isCameraRunning) {
      const status = synth.getStatus();
      updateHud(
        status,
        latestTouchState.pitchNorm,
        latestTouchState.paceNorm,
        latestTouchState.toneNorm,
        'Touch Pad'
      );
    } else if (isCameraRunning && latestFrame && !latestFrame.isPresent) {
      overlay.render(latestFrame, synth.getStatus(), { showHudBars: true });
    }
    hudRafId = requestAnimationFrame(syncLoop);
  };
  hudRafId = requestAnimationFrame(syncLoop);

  // Clean teardown
  const cleanup = () => {
    if (hudRafId !== null) {
      cancelAnimationFrame(hudRafId);
      hudRafId = null;
    }
    tracker.dispose();
    touchPad.destroy();
    overlay.destroy();
    synth.dispose();
  };

  window.addEventListener('pagehide', cleanup);
  window.addEventListener('beforeunload', cleanup);
}

function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return;
  const { protocol, hostname } = window.location;
  const isSupportedOrigin =
    protocol === 'https:' ||
    hostname === 'localhost' ||
    hostname === '127.0.0.1';

  if (!isSupportedOrigin) return;

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Service worker registration is optional in unsupported contexts
    });
  });
}

initStudio();
registerServiceWorker();
