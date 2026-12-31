import './styles.css';
import { BACKING_TRACKS, BackingTrackEngine } from './audio/backingTrack';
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
import { GestureHudController } from './ui/gestureHud';
import { GuidedCoach } from './ui/guidedCoach';
import { PhysicalInstrumentStage } from './ui/physicalStage';
import { SnapGestureDetector } from './ui/snapDetector';
import { TouchPad, type TouchPadState } from './ui/touchPad';
import { HandTracker } from './vision/handTracker';

const PRESETS: Array<{ id: InstrumentPreset; label: string }> = [
  { id: 'drum-jazz', label: 'Drum + Jazz' },
  { id: 'drum-kit', label: 'Drum Kit' },
  { id: 'electric-piano', label: 'Electric Piano' },
  { id: 'plucked-harp', label: 'Plucked Harp' },
  { id: 'bass-lead', label: 'Bass Lead' },
  { id: 'warm-pad', label: 'Warm Pad' }
];

const SCALES: Array<{ id: ScaleName; label: string }> = [
  { id: 'dorian', label: 'Jazz Dorian' },
  { id: 'minor-pentatonic', label: 'Minor Pent.' },
  { id: 'major-pentatonic', label: 'Major Pent.' },
  { id: 'major', label: 'Major' },
  { id: 'chromatic', label: 'Chromatic' }
];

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
  return 'Camera unavailable. Tap any instrument on screen to play.';
}

function initStudio(): void {
  const stageViewportEl = getRequiredElement<HTMLElement>('stage-viewport');
  const videoEl = getRequiredElement<HTMLVideoElement>('camera-video');
  const canvasEl = getRequiredElement<HTMLCanvasElement>('gesture-canvas');
  const physicalStageEl = getRequiredElement<HTMLElement>('physical-stage');
  const stagePlaceholderEl = getRequiredElement<HTMLDivElement>('stage-placeholder');
  const stageErrorEl = getRequiredElement<HTMLDivElement>('stage-error');

  const statusPillEl = getRequiredElement<HTMLSpanElement>('status-pill');
  const statusTextEl = getRequiredElement<HTMLSpanElement>('status-text');
  const audioUnlockPillEl = getRequiredElement<HTMLSpanElement>('audio-unlock-pill');
  const toggleBtnEl = getRequiredElement<HTMLButtonElement>('toggle-studio-btn');
  const toggleLabelEl = getRequiredElement<HTMLSpanElement>('toggle-studio-label');
  const fullscreenBtnEl = getRequiredElement<HTMLButtonElement>('fullscreen-btn');
  const fullscreenLabelEl = getRequiredElement<HTMLSpanElement>('fullscreen-label');
  const cursorToggleBtnEl = getRequiredElement<HTMLButtonElement>('cursor-toggle-btn');
  const cursorToggleLabelEl = getRequiredElement<HTMLSpanElement>('cursor-toggle-label');
  const guideToggleBtnEl = getRequiredElement<HTMLButtonElement>('guide-toggle-btn');
  const guideToggleLabelEl = getRequiredElement<HTMLSpanElement>('guide-toggle-label');
  const guideBannerEl = getRequiredElement<HTMLDivElement>('guide-banner');
  const guideTargetTextEl = getRequiredElement<HTMLElement>('guide-target-text');
  const guideCountdownBarEl = getRequiredElement<HTMLDivElement>('guide-countdown-bar');
  const guideScoreTextEl = getRequiredElement<HTMLSpanElement>('guide-score-text');
  const guideStreakTextEl = getRequiredElement<HTMLSpanElement>('guide-streak-text');
  const airControlsEl = getRequiredElement<HTMLElement>('air-controls');
  const padDrawerBtnEl = getRequiredElement<HTMLButtonElement>('pad-drawer-btn');
  const closePadDrawerBtnEl = getRequiredElement<HTMLButtonElement>('close-pad-drawer-btn');
  const touchPadDrawerEl = getRequiredElement<HTMLElement>('touch-pad-drawer');

  // Gesture-Controllable Top Setting Tiles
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
  const tileMusicEl = getRequiredElement<HTMLButtonElement>('tile-music');
  const tileMusicValEl = getRequiredElement<HTMLSpanElement>('tile-music-value');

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

  const synth = new SynthEngine({
    preset: 'drum-jazz',
    scale: 'dorian',
    pitchMode: 'quantized',
    arpeggioPulse: false
  });

  let presetIndex = 0;
  let scaleIndex = 0;
  let musicIndex = 0;
  let pitchMode: PitchMode = 'quantized';
  let pulseEnabled = false;

  const backingTrack = new BackingTrackEngine();
  const guidedCoach = new GuidedCoach();

  let facingMode: CameraFacingMode = 'user';
  let isCameraRunning = false;
  let isToggling = false;
  let cursorEnabled = false;
  let latestFrame: GestureFrame | null = null;
  let vrPulseTimeoutId: number | null = null;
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
      // Browser autoplay policy may suspend until first interaction
    }
    refreshAudioUnlockBanner();
  }

  const snapDetector = new SnapGestureDetector();

  function setCursorEnabled(next: boolean): void {
    cursorEnabled = next;
    gestureHud.setCursorEnabled(next);
    cursorToggleBtnEl.classList.toggle('is-active', next);
    cursorToggleBtnEl.setAttribute('aria-pressed', next ? 'true' : 'false');
    cursorToggleLabelEl.textContent = next
      ? 'Cursor: ON (Snap Off)'
      : 'Cursor: Resting (Snap)';
    airControlsEl.classList.toggle('is-rested', !next);
    airControlsEl.classList.toggle('is-cursor-active', next);
  }

  cursorToggleBtnEl.addEventListener('click', () => {
    setCursorEnabled(!cursorEnabled);
  });

  const handleGlobalGestureUnlock = (event?: Event) => {
    void tryUnlockAudio();
    if (event instanceof KeyboardEvent && (event.key === 'c' || event.key === 'C')) {
      setCursorEnabled(!cursorEnabled);
    }
  };
  window.addEventListener('pointerdown', handleGlobalGestureUnlock, { passive: true });
  window.addEventListener('keydown', handleGlobalGestureUnlock, { passive: true });

  function cyclePreset(): void {
    presetIndex = (presetIndex + 1) % PRESETS.length;
    const next = PRESETS[presetIndex];
    synth.setConfig({ preset: next.id });
    tilePresetValEl.textContent = next.label;
    physicalStage.setInstrument(next.id, SCALES[scaleIndex].id);
    if (guidedCoach.isEnabled()) {
      guidedCoach.setLesson(next.id, physicalStage.getElements());
    }
  }

  function cycleScale(): void {
    scaleIndex = (scaleIndex + 1) % SCALES.length;
    const next = SCALES[scaleIndex];
    synth.setConfig({ scale: next.id });
    tileScaleValEl.textContent = next.label;
    physicalStage.setInstrument(PRESETS[presetIndex].id, next.id);
    if (guidedCoach.isEnabled()) {
      guidedCoach.setLesson(PRESETS[presetIndex].id, physicalStage.getElements());
    }
  }

  async function cycleMusic(): Promise<void> {
    await tryUnlockAudio();
    musicIndex = (musicIndex + 1) % BACKING_TRACKS.length;
    const next = BACKING_TRACKS[musicIndex];
    backingTrack.setTrack(next.id);
    tileMusicValEl.textContent = next.label;
    tileMusicEl.classList.toggle('is-on', next.id !== 'off');
  }

  function toggleGuidedMode(): void {
    const nextEnabled = !guidedCoach.isEnabled();
    guidedCoach.setEnabled(
      nextEnabled,
      PRESETS[presetIndex].id,
      physicalStage.getElements(),
      performance.now()
    );
    guideToggleBtnEl.classList.toggle('is-active', nextEnabled);
    guideToggleBtnEl.setAttribute('aria-pressed', nextEnabled ? 'true' : 'false');
    guideToggleLabelEl.textContent = nextEnabled ? 'Guide: On' : 'Guide: Off';
    guideBannerEl.hidden = !nextEnabled;
    if (!nextEnabled) {
      physicalStage.applyGuidedState(guidedCoach.update());
    }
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

  guideToggleBtnEl.addEventListener('click', toggleGuidedMode);
  tilePresetEl.addEventListener('dblclick', cyclePreset);
  tileScaleEl.addEventListener('dblclick', cycleScale);
  tilePitchModeEl.addEventListener('dblclick', togglePitchMode);
  tilePulseEl.addEventListener('dblclick', togglePulse);
  tileFlipCamEl.addEventListener('dblclick', () => {
    void flipCamera();
  });
  tileMusicEl.addEventListener('dblclick', () => {
    void cycleMusic();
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
      { id: 'tile-preset', element: tilePresetEl, onActivate: cyclePreset },
      { id: 'tile-scale', element: tileScaleEl, onActivate: cycleScale },
      { id: 'tile-pitch-mode', element: tilePitchModeEl, onActivate: togglePitchMode },
      { id: 'tile-pulse', element: tilePulseEl, onActivate: togglePulse },
      { id: 'tile-flip-cam', element: tileFlipCamEl, onActivate: () => void flipCamera() },
      { id: 'tile-music', element: tileMusicEl, onActivate: () => void cycleMusic() }
    ]
  });

  const physicalStage = new PhysicalInstrumentStage({
    stageElement: stageViewportEl,
    videoElement: videoEl,
    containerEl: physicalStageEl,
    preset: PRESETS[presetIndex].id,
    scale: SCALES[scaleIndex].id,
    mirrored: facingMode === 'user',
    onManualTap: async (trigger) => {
      await tryUnlockAudio();
      const tappedId =
        physicalStage.getElements().find((el) => el.trigger.label === trigger.label)?.id ??
        null;
      if (tappedId) {
        guidedCoach.recordStrikes([tappedId], performance.now());
      }
      const status = synth.triggerPhysicalStrikes([trigger]);
      updateHud(status, 0.5, 0.45, 0.65, trigger.label);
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
      // Viewport remains full-screen 100dvh even if Fullscreen API requires a tap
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
      // Ignore if restricted
    }
    syncFullscreenButton();
  });
  document.addEventListener('fullscreenchange', syncFullscreenButton);

  function applyMirroring(mode: CameraFacingMode): void {
    const mirrored = mode === 'user';
    videoEl.classList.toggle('is-mirrored', mirrored);
    overlay.setMirrored(mirrored);
    gestureHud.setMirrored(mirrored);
    physicalStage.setMirrored(mirrored);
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
    try {
      latestFrame = frame;
      refreshAudioUnlockBanner();

      const nowMs = performance.now();
      if (snapDetector.update(frame, nowMs)) {
        setCursorEnabled(!cursorEnabled);
      }

      const hudResult = gestureHud.update(frame, nowMs);

      let hoveredCount = 0;
      let strikeCount = 0;

      if (!latestTouchState.active) {
        if (!hudResult.isHoveringControls) {
          const stageResult = physicalStage.update(frame, nowMs);
          hoveredCount = stageResult.hoveredIds.length;
          strikeCount = stageResult.strikes.length;

          if (strikeCount > 0) {
            guidedCoach.recordStrikes(
              stageResult.strikes.map((s) => s.id),
              nowMs
            );
          }

          const allHands = [frame, ...(frame.secondaryHands ?? [])].filter((h) => h.isPresent);
          const maxPace = allHands.length
            ? Math.max(...allHands.map((h) => clamp01(h.paceNorm)))
            : frame.paceNorm;
          const avgTone = allHands.length
            ? allHands.reduce((acc, h) => acc + clamp01(h.toneNorm), 0) / allHands.length
            : frame.toneNorm;

          synth.triggerPhysicalStrikes(
            stageResult.strikes.map((s) => s.trigger),
            { paceNorm: maxPace, toneNorm: avgTone }
          );

          if (strikeCount > 0) {
            if (vrPulseTimeoutId !== null) window.clearTimeout(vrPulseTimeoutId);
            vrPulseTimeoutId = window.setTimeout(() => {
              synth.releaseAll();
            }, 240);
          }
        } else {
          physicalStage.update(null, nowMs);
        }
      }

      const audioStatus = synth.getStatus();
      overlay.render(frame, audioStatus, {
        showHudBars: false,
        showCursor: cursorEnabled,
        airPointers: hudResult.pointers
      });

      if (frame.isPresent) {
        const extraHands = frame.secondaryHands ?? [];
        const totalHands = 1 + extraHands.length;
        const anyTrigger = !hudResult.isHoveringControls && strikeCount > 0;

        handednessPillEl.hidden = false;
        handednessLabelEl.textContent =
          totalHands > 1
            ? `${totalHands} Hands (${[frame.handedness, ...extraHands.map((h) => h.handedness)].join(' + ')})`
            : `${frame.handedness} Hand`;

        setStatus(
          anyTrigger ? 'live' : 'ready',
          hudResult.isHoveringControls
            ? 'Selecting Setting'
            : strikeCount > 0
              ? 'Playing Instrument'
              : totalHands > 1
                ? '2 Hands Tracked'
                : 'Hand Tracked'
        );

        const fingerText = hudResult.isHoveringControls
          ? 'Air-Touch HUD'
          : strikeCount > 0
            ? audioStatus.currentNoteLabel
            : hoveredCount > 0
              ? 'Over Key/Pad'
              : 'Strike Instrument';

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
          updateHud(audioStatus, 0, 0, 0.35, 'Show Hands');
        }
      }
    } catch (err) {
      console.warn('[Studio] Frame UI sync error:', err);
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
        `${formatErrorMessage(err)} Tap any physical instrument on screen to play.`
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
    snapDetector.reset();
    setCursorEnabled(false);
    physicalStage.reset();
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
    updateHud(status, 0, 0, 0.35, 'Strike Ready');
  }

  toggleBtnEl.addEventListener('click', () => {
    if (isCameraRunning) {
      stopStudio();
    } else {
      void startStudio();
    }
  });

  updateHud(synth.getStatus(), 0, 0, 0.35, 'Strike Ready');

  // Auto-initialize full-screen physical instrument stage, audio, and 2-hand camera tracking on launch
  void startStudio();

  let hudRafId: number | null = null;
  const syncLoop = () => {
    if (guidedCoach.isEnabled()) {
      const guideState = guidedCoach.update(performance.now());
      physicalStage.applyGuidedState(guideState);
      guideTargetTextEl.textContent = guideState.isHitWindow
        ? `STRIKE ${guideState.targetLabel}!`
        : `NEXT: ${guideState.targetLabel} in ${guideState.countdownSeconds.toFixed(1)}s`;
      guideCountdownBarEl.style.width = `${Math.round(guideState.progressNorm * 100)}%`;
      guideScoreTextEl.textContent = `Score: ${guideState.score}`;
      guideStreakTextEl.textContent = `Streak: ${guideState.streak}`;
    }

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
    backingTrack.dispose();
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
