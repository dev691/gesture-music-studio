import './styles.css';
import { SynthEngine } from './audio/synthEngine';
import type {
  AudioStatus,
  CameraFacingMode,
  GestureFrame,
  InstrumentPreset,
  PitchMode,
  ScaleName,
  StageMode,
  VrInstrumentZoneId
} from './shared/contracts';
import { CanvasOverlay } from './ui/canvasOverlay';
import { GestureHudController } from './ui/gestureHud';
import { TouchPad, type TouchPadState } from './ui/touchPad';
import { VrInstrumentStage } from './ui/vrInstruments';
import { HandTracker } from './vision/handTracker';

const PRESETS: Array<{ id: InstrumentPreset; label: string }> = [
  { id: 'drum-kit', label: 'Drum Kit' },
  { id: 'warm-pad', label: 'Warm Pad' },
  { id: 'electric-piano', label: 'Electric Piano' },
  { id: 'plucked-harp', label: 'Plucked Harp' },
  { id: 'bass-lead', label: 'Bass Lead' }
];

const SCALES: Array<{ id: ScaleName; label: string }> = [
  { id: 'dorian', label: 'Jazz Dorian' },
  { id: 'minor-pentatonic', label: 'Minor Pent.' },
  { id: 'major-pentatonic', label: 'Major Pent.' },
  { id: 'major', label: 'Major' },
  { id: 'chromatic', label: 'Chromatic' }
];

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
  return 'Camera unavailable. Tap any VR pad or open Pad to play.';
}

function initStudio(): void {
  const stageViewportEl = getRequiredElement<HTMLElement>('stage-viewport');
  const videoEl = getRequiredElement<HTMLVideoElement>('camera-video');
  const canvasEl = getRequiredElement<HTMLCanvasElement>('gesture-canvas');
  const vrStageEl = getRequiredElement<HTMLElement>('vr-stage');
  const stagePlaceholderEl = getRequiredElement<HTMLDivElement>('stage-placeholder');
  const stageErrorEl = getRequiredElement<HTMLDivElement>('stage-error');

  const statusPillEl = getRequiredElement<HTMLSpanElement>('status-pill');
  const statusTextEl = getRequiredElement<HTMLSpanElement>('status-text');
  const audioUnlockPillEl = getRequiredElement<HTMLSpanElement>('audio-unlock-pill');
  const toggleBtnEl = getRequiredElement<HTMLButtonElement>('toggle-studio-btn');
  const toggleLabelEl = getRequiredElement<HTMLSpanElement>('toggle-studio-label');
  const fullscreenBtnEl = getRequiredElement<HTMLButtonElement>('fullscreen-btn');
  const fullscreenLabelEl = getRequiredElement<HTMLSpanElement>('fullscreen-label');
  const padDrawerBtnEl = getRequiredElement<HTMLButtonElement>('pad-drawer-btn');
  const closePadDrawerBtnEl = getRequiredElement<HTMLButtonElement>('close-pad-drawer-btn');
  const touchPadDrawerEl = getRequiredElement<HTMLElement>('touch-pad-drawer');

  // Gesture-Controllable Top Setting Tiles
  const tileStageModeEl = getRequiredElement<HTMLButtonElement>('tile-stage-mode');
  const tileStageModeValEl = getRequiredElement<HTMLSpanElement>('tile-stage-mode-value');
  const tilePresetEl = getRequiredElement<HTMLButtonElement>('tile-preset');
  const tilePresetValEl = getRequiredElement<HTMLSpanElement>('tile-preset-value');
  const tileScaleEl = getRequiredElement<HTMLButtonElement>('tile-scale');
  const tileScaleValEl = getRequiredElement<HTMLSpanElement>('tile-scale-value');
  const tilePitchModeEl = getRequiredElement<HTMLButtonElement>('tile-pitch-mode');
  const tilePitchModeValEl = getRequiredElement<HTMLSpanElement>('tile-pitch-mode-value');
  const tilePulseEl = getRequiredElement<HTMLButtonElement>('tile-pulse');
  const tilePulseValEl = getRequiredElement<HTMLSpanElement>('tile-pulse-value');
  const tileFlipCamEl = getRequiredElement<HTMLButtonElement>('tile-flip-cam');
  const tileFlipCamValEl = getRequiredElement<HTMLSpanElement>('tile-flip-cam-value');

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

  const touchPadEl = getRequiredElement<HTMLDivElement>('touch-pad');
  const touchPadCanvasEl = getRequiredElement<HTMLCanvasElement>('touch-pad-canvas');

  const vrZoneElements = new Map<VrInstrumentZoneId, HTMLElement>();
  for (const el of document.querySelectorAll<HTMLElement>('[data-vr-zone]')) {
    const zoneId = el.dataset.vrZone as VrInstrumentZoneId | undefined;
    if (zoneId) {
      vrZoneElements.set(zoneId, el);
    }
  }

  const synth = new SynthEngine({
    preset: 'drum-kit',
    scale: 'dorian',
    pitchMode: 'quantized',
    arpeggioPulse: false
  });

  let stageMode: StageMode = 'vr-stage';
  let presetIndex = 0;
  let scaleIndex = 0;
  let pitchMode: PitchMode = 'quantized';
  let pulseEnabled = false;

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

  function refreshAudioUnlockBanner(): void {
    audioUnlockPillEl.hidden = synth.isContextRunning();
  }

  async function tryUnlockAudio(): Promise<void> {
    try {
      await synth.unlockAudio();
    } catch {
      // Browser autoplay policy may suspend until first user interaction
    }
    refreshAudioUnlockBanner();
  }

  // Automatic silent unlock on first tap/key anywhere if the browser suspended audio on load
  const handleGlobalGestureUnlock = () => {
    void tryUnlockAudio();
  };
  window.addEventListener('pointerdown', handleGlobalGestureUnlock, { passive: true });
  window.addEventListener('keydown', handleGlobalGestureUnlock, { passive: true });

  function toggleStageMode(): void {
    stageMode = stageMode === 'vr-stage' ? 'air-synth' : 'vr-stage';
    const isVr = stageMode === 'vr-stage';
    vrStageEl.hidden = !isVr;
    vrStage.setEnabled(isVr);
    tileStageModeEl.classList.toggle('is-on', isVr);
    tileStageModeValEl.textContent = isVr ? 'VR Stage' : 'Free Synth';
    synth.releaseAll();
  }

  function cyclePreset(): void {
    presetIndex = (presetIndex + 1) % PRESETS.length;
    const next = PRESETS[presetIndex];
    synth.setConfig({ preset: next.id });
    tilePresetValEl.textContent = next.label;
  }

  function cycleScale(): void {
    scaleIndex = (scaleIndex + 1) % SCALES.length;
    const next = SCALES[scaleIndex];
    synth.setConfig({ scale: next.id });
    tileScaleValEl.textContent = next.label;
  }

  function togglePitchMode(): void {
    pitchMode = pitchMode === 'quantized' ? 'glide' : 'quantized';
    synth.setConfig({ pitchMode });
    tilePitchModeValEl.textContent = pitchMode === 'quantized' ? 'Quantized' : 'Glide';
  }

  function togglePulse(): void {
    pulseEnabled = !pulseEnabled;
    synth.setConfig({ arpeggioPulse: pulseEnabled });
    tilePulseValEl.textContent = pulseEnabled ? 'Pulse On' : 'Pulse Off';
    tilePulseEl.classList.toggle('is-on', pulseEnabled);
  }

  async function flipCamera(): Promise<void> {
    const nextMode: CameraFacingMode =
      facingMode === 'user' ? 'environment' : 'user';
    facingMode = nextMode;
    tileFlipCamValEl.textContent = nextMode === 'user' ? 'Front' : 'Rear';
    applyMirroring(nextMode);
    if (isCameraRunning) {
      try {
        await tracker.switchCamera(nextMode);
        showStageError(null);
      } catch (err) {
        showStageError(formatErrorMessage(err));
      }
    }
  }

  tileStageModeEl.addEventListener('click', toggleStageMode);
  tilePresetEl.addEventListener('click', cyclePreset);
  tileScaleEl.addEventListener('click', cycleScale);
  tilePitchModeEl.addEventListener('click', togglePitchMode);
  tilePulseEl.addEventListener('click', togglePulse);
  tileFlipCamEl.addEventListener('click', () => {
    void flipCamera();
  });

  const overlay = new CanvasOverlay({
    canvas: canvasEl,
    video: videoEl,
    mirrored: facingMode === 'user'
  });

  const gestureHud = new GestureHudController({
    stageElement: stageViewportEl,
    videoElement: videoEl,
    mirrored: facingMode === 'user',
    tiles: [
      { id: 'tile-stage-mode', element: tileStageModeEl, onActivate: toggleStageMode },
      { id: 'tile-preset', element: tilePresetEl, onActivate: cyclePreset },
      { id: 'tile-scale', element: tileScaleEl, onActivate: cycleScale },
      { id: 'tile-pitch-mode', element: tilePitchModeEl, onActivate: togglePitchMode },
      { id: 'tile-pulse', element: tilePulseEl, onActivate: togglePulse },
      { id: 'tile-flip-cam', element: tileFlipCamEl, onActivate: () => void flipCamera() }
    ]
  });

  const vrStage = new VrInstrumentStage({
    stageElement: stageViewportEl,
    videoElement: videoEl,
    zoneElements: vrZoneElements,
    mirrored: facingMode === 'user',
    onManualTap: async (zoneId) => {
      await tryUnlockAudio();
      const status = synth.triggerVrZoneHits([
        { zoneId, pitchNorm: 0.5, paceNorm: 0.45, toneNorm: 0.65 }
      ]);
      updateHud(status, 0.5, 0.45, 0.65, 'VR Pad Tap');
    }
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

  function setPadDrawerOpen(open: boolean): void {
    touchPadDrawerEl.hidden = !open;
    padDrawerBtnEl.classList.toggle('is-active', open);
    padDrawerBtnEl.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  padDrawerBtnEl.addEventListener('click', () => {
    setPadDrawerOpen(touchPadDrawerEl.hidden);
  });
  closePadDrawerBtnEl.addEventListener('click', () => {
    setPadDrawerOpen(false);
  });

  function syncFullscreenButton(): void {
    const isFs = Boolean(document.fullscreenElement);
    fullscreenBtnEl.setAttribute('aria-pressed', isFs ? 'true' : 'false');
    fullscreenBtnEl.classList.toggle('is-active', isFs);
    fullscreenLabelEl.textContent = isFs ? 'Exit Full' : 'Fullscreen';
  }

  async function tryRequestFullscreen(): Promise<void> {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Browsers may block unprompted fullscreen until first gesture; viewport is still 100dvh
    }
    syncFullscreenButton();
  }

  fullscreenBtnEl.addEventListener('click', async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore if fullscreen API is restricted
    }
    syncFullscreenButton();
  });
  document.addEventListener('fullscreenchange', syncFullscreenButton);

  function applyMirroring(mode: CameraFacingMode): void {
    const mirrored = mode === 'user';
    videoEl.classList.toggle('is-mirrored', mirrored);
    overlay.setMirrored(mirrored);
    gestureHud.setMirrored(mirrored);
    vrStage.setMirrored(mirrored);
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
    refreshAudioUnlockBanner();

    const nowMs = performance.now();
    const hudResult = gestureHud.update(frame, nowMs);

    let vrHoveredCount = 0;
    let vrStrikeCount = 0;

    if (!latestTouchState.active) {
      if (stageMode === 'vr-stage' && !hudResult.isHoveringControls) {
        const vrResult = vrStage.update(frame, nowMs);
        vrHoveredCount = vrResult.hoveredZones.length;
        vrStrikeCount = vrResult.strikes.length;

        const allHands = [frame, ...(frame.secondaryHands ?? [])].filter((h) => h.isPresent);
        const maxPace = allHands.length
          ? Math.max(...allHands.map((h) => clamp01(h.paceNorm)))
          : frame.paceNorm;
        const avgTone = allHands.length
          ? allHands.reduce((acc, h) => acc + clamp01(h.toneNorm), 0) / allHands.length
          : frame.toneNorm;

        synth.triggerVrZoneHits(vrResult.strikes, {
          paceNorm: maxPace,
          toneNorm: avgTone
        });
      } else {
        vrStage.update(null, nowMs);
        const audioFrame: GestureFrame = hudResult.isHoveringControls
          ? {
              ...frame,
              triggerActive: false,
              secondaryHands: frame.secondaryHands?.map((h) => ({
                ...h,
                triggerActive: false
              }))
            }
          : frame;
        synth.updateFromGesture(audioFrame);
      }
    }

    const audioStatus = synth.getStatus();
    overlay.render(frame, audioStatus, {
      showHudBars: false,
      airPointers: hudResult.pointers
    });

    if (frame.isPresent) {
      const extraHands = frame.secondaryHands ?? [];
      const totalHands = 1 + extraHands.length;
      const anyTrigger =
        !hudResult.isHoveringControls &&
        (vrStrikeCount > 0 || frame.triggerActive || extraHands.some((h) => h.triggerActive));

      handednessPillEl.hidden = false;
      handednessLabelEl.textContent =
        totalHands > 1
          ? `${totalHands} Hands (${[frame.handedness, ...extraHands.map((h) => h.handedness)].join(' + ')})`
          : `${frame.handedness} Hand`;

      setStatus(
        anyTrigger ? 'live' : 'ready',
        hudResult.isHoveringControls
          ? 'Selecting Setting'
          : vrStrikeCount > 0
            ? 'VR Strike'
            : anyTrigger
              ? 'Playing Gesture'
              : totalHands > 1
                ? '2 Hands Tracked'
                : 'Hand Tracked'
      );

      const fingerText = hudResult.isHoveringControls
        ? 'Air-Touch HUD'
        : stageMode === 'vr-stage'
          ? vrStrikeCount > 0
            ? 'VR Strike!'
            : vrHoveredCount > 0
              ? 'Over Instrument'
              : 'Strike a Pad'
          : frame.triggerActive
            ? extraHands.some((h) => h.triggerActive)
              ? `${FINGER_NAMES[frame.activeFingerIndex]} + 2nd`
              : FINGER_NAMES[frame.activeFingerIndex]
            : totalHands > 1
              ? 'Open Hands'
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
        setStatus('ready', isCameraRunning ? 'Scanning Hands' : 'Standby');
        updateHud(
          audioStatus,
          0,
          0,
          0.35,
          stageMode === 'vr-stage' ? 'Show Hands' : 'Pinch Ready'
        );
      }
    }
  }

  const tracker = new HandTracker({
    videoElement: videoEl,
    onFrame: syncUiFromFrame,
    onError: (err) => {
      showStageError(formatErrorMessage(err));
      setStatus('error', 'Camera Unavailable');
    }
  });

  const touchPad = new TouchPad({
    container: touchPadEl,
    canvas: touchPadCanvasEl,
    onFirstInteract: async () => {
      await tryUnlockAudio();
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
        setStatus('manual', 'Touch Pad');
        updateHud(
          audioStatus,
          state.pitchNorm,
          state.paceNorm,
          state.toneNorm,
          'Touch Pad'
        );
      } else if (!isCameraRunning) {
        setStatus(
          audioStatus.isAudioReady ? 'ready' : 'idle',
          audioStatus.isAudioReady ? 'Audio Ready' : 'Standby'
        );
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

    await tryUnlockAudio();
    void tryRequestFullscreen();

    try {
      applyMirroring(facingMode);
      await tracker.start(facingMode);

      isCameraRunning = true;
      stagePlaceholderEl.classList.add('is-hidden');
      toggleBtnEl.classList.add('is-active');
      toggleBtnEl.setAttribute('aria-pressed', 'true');
      toggleLabelEl.textContent = 'Stop';
      setStatus('ready', 'Scanning Hands');
    } catch (err) {
      isCameraRunning = false;
      stagePlaceholderEl.classList.remove('is-hidden');
      toggleBtnEl.classList.remove('is-active');
      toggleBtnEl.setAttribute('aria-pressed', 'false');
      toggleLabelEl.textContent = 'Start';
      showStageError(
        `${formatErrorMessage(err)} Tap any VR instrument pad on screen to play.`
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
    gestureHud.reset();
    vrStage.reset();
    overlay.clear();

    isCameraRunning = false;
    latestFrame = null;
    handednessPillEl.hidden = true;
    stagePlaceholderEl.classList.remove('is-hidden');
    toggleBtnEl.classList.remove('is-active');
    toggleBtnEl.setAttribute('aria-pressed', 'false');
    toggleLabelEl.textContent = 'Start';

    const status = synth.getStatus();
    setStatus(
      status.isAudioReady ? 'ready' : 'idle',
      status.isAudioReady ? 'Audio Ready' : 'Standby'
    );
    updateHud(status, 0, 0, 0.35, 'VR Strike Ready');
  }

  toggleBtnEl.addEventListener('click', () => {
    if (isCameraRunning) {
      stopStudio();
    } else {
      void startStudio();
    }
  });

  updateHud(synth.getStatus(), 0, 0, 0.35, 'VR Strike Ready');

  // Auto-initialize full-screen VR stage, audio, and 2-hand camera tracking immediately on launch
  void startStudio();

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
      overlay.render(latestFrame, synth.getStatus(), { showHudBars: false });
    }
    hudRafId = requestAnimationFrame(syncLoop);
  };
  hudRafId = requestAnimationFrame(syncLoop);

  const cleanup = () => {
    if (hudRafId !== null) {
      cancelAnimationFrame(hudRafId);
      hudRafId = null;
    }
    window.removeEventListener('pointerdown', handleGlobalGestureUnlock);
    window.removeEventListener('keydown', handleGlobalGestureUnlock);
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
      // Optional in unsupported contexts
    });
  });
}

initStudio();
registerServiceWorker();
