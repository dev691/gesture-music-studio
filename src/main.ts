/**
 * Nishant's Project #01 — Gesture Music Studio
 */
import './styles.css';
import { BACKING_TRACKS, BackingTrackEngine } from './audio/backingTrack';
import { BeatLooper, type BeatLooperState } from './audio/beatLooper';
import { SynthEngine } from './audio/synthEngine';
import type {
  AudioStatus,
  CameraFacingMode,
  GestureFrame,
  InstrumentPreset,
  PhysicalTriggerSpec,
  PitchMode,
  ScaleName
} from './shared/contracts';
import { CanvasOverlay } from './ui/canvasOverlay';
import { ClapMenuDetector } from './ui/clapDetector';
import { GuidedCoach } from './ui/guidedCoach';
import { PhysicalInstrumentStage } from './ui/physicalStage';
import { RadialMenuController } from './ui/radialMenu';
import { TouchPad, type TouchPadState } from './ui/touchPad';
import { VoiceCommandController } from './ui/voiceCommands';
import { detectFlatHandVolumePercent } from './ui/volumeGesture';
import { HandTracker } from './vision/handTracker';

const PRESETS: Array<{ id: InstrumentPreset; label: string }> = [
  { id: 'dj-pad', label: 'DJ Launchpad' },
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
  const mirrorToggleBtnEl = getRequiredElement<HTMLButtonElement>('mirror-toggle-btn');
  const mirrorToggleLabelEl = getRequiredElement<HTMLSpanElement>('mirror-toggle-label');
  const voiceToggleBtnEl = getRequiredElement<HTMLButtonElement>('voice-toggle-btn');
  const voiceToggleLabelEl = getRequiredElement<HTMLSpanElement>('voice-toggle-label');
  const loopBtnEl = getRequiredElement<HTMLButtonElement>('loop-btn');
  const loopBtnLabelEl = getRequiredElement<HTMLSpanElement>('loop-btn-label');
  const guideToggleBtnEl = getRequiredElement<HTMLButtonElement>('guide-toggle-btn');
  const guideToggleLabelEl = getRequiredElement<HTMLSpanElement>('guide-toggle-label');
  const guideBannerEl = getRequiredElement<HTMLDivElement>('guide-banner');
  const guideBeatDotEl = getRequiredElement<HTMLSpanElement>('guide-beat-dot');
  const guideTargetTextEl = getRequiredElement<HTMLElement>('guide-target-text');
  const guideJudgmentPillEl = getRequiredElement<HTMLSpanElement>('guide-judgment-pill');
  const guideCountdownBarEl = getRequiredElement<HTMLDivElement>('guide-countdown-bar');
  const guideAccuracyTextEl = getRequiredElement<HTMLSpanElement>('guide-accuracy-text');
  const guideScoreTextEl = getRequiredElement<HTMLSpanElement>('guide-score-text');
  const guideStreakTextEl = getRequiredElement<HTMLSpanElement>('guide-streak-text');

  const volDownBtnEl = getRequiredElement<HTMLButtonElement>('vol-down-btn');
  const volUpBtnEl = getRequiredElement<HTMLButtonElement>('vol-up-btn');
  const volValueLabelEl = getRequiredElement<HTMLSpanElement>('vol-value-label');

  const radialMenuEl = getRequiredElement<HTMLElement>('radial-menu');
  const radialRingEl = getRequiredElement<HTMLElement>('radial-ring');
  const radialCloseBtnEl = getRequiredElement<HTMLButtonElement>('radial-close-btn');

  const padDrawerBtnEl = getRequiredElement<HTMLButtonElement>('pad-drawer-btn');
  const closePadDrawerBtnEl = getRequiredElement<HTMLButtonElement>('close-pad-drawer-btn');
  const touchPadDrawerEl = getRequiredElement<HTMLElement>('touch-pad-drawer');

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
    preset: 'dj-pad',
    scale: 'dorian',
    pitchMode: 'quantized',
    arpeggioPulse: false
  });
  const backingTrack = new BackingTrackEngine();
  const guidedCoach = new GuidedCoach();
  const clapDetector = new ClapMenuDetector();
  const latchedPads = new Map<string, PhysicalTriggerSpec>();
  let lastLatchedPulseMs = 0;

  function updateLoopButtonUi(state: BeatLooperState): void {
    const isActive = state.mode !== 'idle';
    loopBtnEl.classList.toggle('is-active', isActive);
    loopBtnEl.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    if (state.mode === 'idle') {
      loopBtnLabelEl.textContent = 'Loop: Off';
      radialMenu.setItemValue('rad-loop', 'Off');
    } else if (state.mode === 'armed') {
      loopBtnLabelEl.textContent = 'Loop: Arm';
      radialMenu.setItemValue('rad-loop', 'Armed');
    } else if (state.mode === 'recording') {
      loopBtnLabelEl.textContent = `Rec (${state.eventCount})`;
      radialMenu.setItemValue('rad-loop', 'Recording');
    } else {
      loopBtnLabelEl.textContent = `Loop (${state.eventCount}) · 2x Stop`;
      radialMenu.setItemValue('rad-loop', 'Playing');
    }
  }

  const beatLooper = new BeatLooper({
    defaultLoopMs: 2000,
    onStateChange: updateLoopButtonUi
  });

  function stopAllBeatLoops(): void {
    beatLooper.stopAndClear(performance.now());
    latchedPads.clear();
    synth.stopDjLoop();
    physicalStage.syncLatchedElements(new Set());
  }

  loopBtnEl.addEventListener('click', () => {
    void tryUnlockAudio();
    beatLooper.activate(performance.now());
  });
  loopBtnEl.addEventListener('dblclick', (event) => {
    event.preventDefault();
    stopAllBeatLoops();
  });

  let presetIndex = 0;
  let scaleIndex = 0;
  let musicIndex = 0;
  let pitchMode: PitchMode = 'quantized';
  let volumePercent = 80;

  let facingMode: CameraFacingMode = 'user';
  let isMirrored = true;
  let isStageFullscreen = false;
  let pendingNativeFullscreen = false;
  let isCameraRunning = false;
  let isToggling = false;
  let menuOpen = false;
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

  function applyVolume(nextPercent: number): void {
    volumePercent = synth.setVolumePercent(nextPercent);
    backingTrack.setVolume(volumePercent / 100);
    volValueLabelEl.textContent = `${volumePercent}%`;
    radialMenu.setItemValue('rad-vol-up', `Vol + (${volumePercent}%)`);
    radialMenu.setItemValue('rad-vol-down', `Vol − (${volumePercent}%)`);
  }

  volUpBtnEl.addEventListener('click', () => {
    void tryUnlockAudio();
    applyVolume(volumePercent + 10);
  });
  volDownBtnEl.addEventListener('click', () => {
    void tryUnlockAudio();
    applyVolume(volumePercent - 10);
  });

  function setMenuOpen(next: boolean): void {
    menuOpen = next;
    radialMenu.setOpen(next);
    physicalStageEl.classList.toggle('is-menu-locked', next);
    cursorToggleBtnEl.classList.toggle('is-active', next);
    cursorToggleBtnEl.setAttribute('aria-pressed', next ? 'true' : 'false');
    cursorToggleLabelEl.textContent = next ? 'Menu: OPEN (Clap 1x)' : 'Menu: Clap 2x';
    if (next) {
      synth.releaseAll();
      backingTrack.stop();
    } else if (BACKING_TRACKS[musicIndex].id !== 'off') {
      backingTrack.start();
    }
  }

  cursorToggleBtnEl.addEventListener('click', () => {
    setMenuOpen(!menuOpen);
  });

  const handleGlobalGestureUnlock = (event?: Event) => {
    void tryUnlockAudio();
    if (
      pendingNativeFullscreen &&
      !document.fullscreenElement &&
      document.documentElement.requestFullscreen
    ) {
      pendingNativeFullscreen = false;
      void document.documentElement.requestFullscreen().catch(() => {
        // Cinema Fullscreen CSS layout stays active regardless
      });
    }
    if (event instanceof KeyboardEvent) {
      if (event.key === 'c' || event.key === 'C' || event.key === 'm' || event.key === 'M') {
        setMenuOpen(!menuOpen);
      } else if (event.key === 'f' || event.key === 'F') {
        void toggleFullscreen();
      }
    }
  };
  window.addEventListener('pointerdown', handleGlobalGestureUnlock, { passive: true });
  window.addEventListener('keydown', handleGlobalGestureUnlock, { passive: true });

  function selectPresetById(id: InstrumentPreset): void {
    const idx = PRESETS.findIndex((p) => p.id === id);
    if (idx < 0) return;
    presetIndex = idx;
    const next = PRESETS[idx];
    synth.setConfig({ preset: next.id });
    radialMenu.setItemValue('rad-preset', next.label);
    physicalStage.setInstrument(next.id, SCALES[scaleIndex].id);
    if (guidedCoach.isEnabled()) {
      guidedCoach.setLesson(next.id, physicalStage.getElements());
    }
  }

  function cyclePreset(): void {
    const nextIdx = (presetIndex + 1) % PRESETS.length;
    selectPresetById(PRESETS[nextIdx].id);
  }

  function cycleScale(): void {
    scaleIndex = (scaleIndex + 1) % SCALES.length;
    const next = SCALES[scaleIndex];
    synth.setConfig({ scale: next.id });
    radialMenu.setItemValue('rad-scale', next.label);
    physicalStage.setInstrument(PRESETS[presetIndex].id, next.id);
    if (guidedCoach.isEnabled()) {
      guidedCoach.setLesson(PRESETS[presetIndex].id, physicalStage.getElements());
    }
  }

  function togglePitchMode(): void {
    pitchMode = pitchMode === 'quantized' ? 'glide' : 'quantized';
    synth.setConfig({ pitchMode });
    radialMenu.setItemValue('rad-pitch', pitchMode === 'quantized' ? 'Quantized' : 'Glide');
  }

  async function cycleMusic(): Promise<void> {
    await tryUnlockAudio();
    musicIndex = (musicIndex + 1) % BACKING_TRACKS.length;
    const next = BACKING_TRACKS[musicIndex];
    backingTrack.setTrack(next.id);
    radialMenu.setItemValue('rad-music', next.label);
  }

  function toggleGuidedMode(): void {
    const nextEnabled = !guidedCoach.isEnabled();
    const musicAnalysis = backingTrack.getLiveMusicAnalysis();
    const intervalMs = musicAnalysis.active ? musicAnalysis.beatIntervalMs : 1600;
    guidedCoach.setEnabled(
      nextEnabled,
      PRESETS[presetIndex].id,
      physicalStage.getElements(),
      performance.now(),
      intervalMs
    );
    guideToggleBtnEl.classList.toggle('is-active', nextEnabled);
    guideToggleBtnEl.setAttribute('aria-pressed', nextEnabled ? 'true' : 'false');
    guideToggleLabelEl.textContent = nextEnabled ? 'Guide: On' : 'Guide: Off';
    guideBannerEl.hidden = !nextEnabled;
    radialMenu.setItemValue('rad-guide', nextEnabled ? 'On' : 'Off');
    if (!nextEnabled) {
      physicalStage.applyGuidedState(guidedCoach.update());
    }
  }

  async function flipCamera(): Promise<void> {
    const nextMode: CameraFacingMode =
      facingMode === 'user' ? 'environment' : 'user';
    facingMode = nextMode;
    radialMenu.setItemValue('rad-facing', nextMode === 'user' ? 'Front' : 'Rear');
    applyMirroring(nextMode === 'user');
    radialMenu.setItemValue('rad-cam', isMirrored ? 'Mirror On' : 'Normal');
    if (isCameraRunning) {
      try {
        await tracker.switchCamera(nextMode);
        showStageError(null);
      } catch (err) {
        showStageError(formatErrorMessage(err));
      }
    }
  }

  function toggleMirror(): void {
    applyMirroring(!isMirrored);
    radialMenu.setItemValue('rad-cam', isMirrored ? 'Mirror On' : 'Normal');
  }

  mirrorToggleBtnEl.addEventListener('click', toggleMirror);

  guideToggleBtnEl.addEventListener('click', toggleGuidedMode);

  const voiceCommands = new VoiceCommandController({
    onCommand: (action) => {
      void tryUnlockAudio();
      switch (action.type) {
        case 'set-menu':
          setMenuOpen(action.open);
          break;
        case 'preset':
          selectPresetById(action.preset);
          if (menuOpen) {
            setMenuOpen(false);
          }
          break;
        case 'guide':
          if (guidedCoach.isEnabled() !== action.enabled) {
            toggleGuidedMode();
          }
          break;
        case 'volume-delta':
          applyVolume(volumePercent + action.delta);
          break;
        case 'music': {
          const mIdx = BACKING_TRACKS.findIndex((t) => t.id === action.trackId);
          if (mIdx >= 0) {
            musicIndex = mIdx;
            backingTrack.setTrack(action.trackId);
            radialMenu.setItemValue('rad-music', BACKING_TRACKS[mIdx].label);
          }
          break;
        }
        case 'mirror-toggle':
          toggleMirror();
          break;
        case 'fullscreen-toggle':
          void toggleFullscreen();
          break;
        case 'loop-activate':
          beatLooper.activate(performance.now());
          break;
        case 'loop-stop':
          stopAllBeatLoops();
          break;
      }
    },
    onTranscript: (transcript, matched) => {
      fingerLabelEl.textContent = matched ? `Voice ✓ "${transcript}"` : `Heard: "${transcript}"`;
    },
    onStateChange: (active, supported, errorCode) => {
      const label = !supported
        ? 'Voice: N/A'
        : errorCode === 'not-allowed' || errorCode === 'service-not-allowed'
          ? 'Voice: Mic Blocked'
          : errorCode === 'audio-capture'
            ? 'Voice: No Mic'
            : active
              ? 'Voice: Listening'
              : 'Voice: Off';
      voiceToggleBtnEl.classList.toggle('is-active', active);
      voiceToggleBtnEl.setAttribute('aria-pressed', active ? 'true' : 'false');
      voiceToggleLabelEl.textContent = label;
      radialMenu.setItemValue('rad-voice', !supported ? 'N/A' : active ? 'Listening' : errorCode ? 'Error' : 'Off');
    }
  });

  voiceToggleBtnEl.addEventListener('click', () => {
    voiceCommands.toggle();
  });

  const overlay = new CanvasOverlay({
    canvas: canvasEl,
    video: videoEl,
    mirrored: isMirrored
  });

  const radialMenu = new RadialMenuController({
    stageElement: stageViewportEl,
    videoElement: videoEl,
    rootEl: radialMenuEl,
    ringEl: radialRingEl,
    centerBtnEl: radialCloseBtnEl,
    mirrored: isMirrored,
    onCloseRequest: () => setMenuOpen(false),
    items: [
      { id: 'rad-preset', kicker: 'Instrument', value: 'DJ Launchpad', onActivate: cyclePreset },
      { id: 'rad-fullscreen', kicker: 'Display', value: 'Fullscreen', onActivate: () => void toggleFullscreen() },
      { id: 'rad-vol-up', kicker: 'Sound', value: 'Vol + (80%)', onActivate: () => applyVolume(volumePercent + 10) },
      { id: 'rad-scale', kicker: 'Scale', value: 'Jazz Dorian', onActivate: cycleScale },
      { id: 'rad-music', kicker: 'BG Music', value: 'Off', onActivate: () => void cycleMusic() },
      { id: 'rad-guide', kicker: 'Guide', value: 'Off', onActivate: toggleGuidedMode },
      { id: 'rad-voice', kicker: 'Voice', value: 'Off', onActivate: () => voiceCommands.toggle() },
      { id: 'rad-pitch', kicker: 'Pitch', value: 'Quantized', onActivate: togglePitchMode },
      { id: 'rad-vol-down', kicker: 'Sound', value: 'Vol − (80%)', onActivate: () => applyVolume(volumePercent - 10) },
      {
        id: 'rad-loop',
        kicker: 'Beat Loop',
        value: 'Off',
        onActivate: () => {
          if (beatLooper.getState().mode === 'playing') {
            stopAllBeatLoops();
          } else {
            beatLooper.activate(performance.now());
          }
        }
      },
      { id: 'rad-cam', kicker: 'Mirror', value: 'Mirror On', onActivate: toggleMirror },
      { id: 'rad-facing', kicker: 'Camera', value: 'Front', onActivate: () => void flipCamera() }
    ]
  });

  const physicalStage = new PhysicalInstrumentStage({
    stageElement: stageViewportEl,
    videoElement: videoEl,
    containerEl: physicalStageEl,
    preset: PRESETS[presetIndex].id,
    scale: SCALES[scaleIndex].id,
    mirrored: isMirrored,
    onManualTap: async (trigger) => {
      if (menuOpen) return;
      await tryUnlockAudio();
      const nowMs = performance.now();
      beatLooper.recordTriggers([trigger], nowMs);
      const tappedId =
        physicalStage.getElements().find((el) => el.trigger.label === trigger.label)?.id ??
        null;
      if (tappedId) {
        guidedCoach.recordStrikes([tappedId], nowMs);
      }
      const status = synth.triggerPhysicalStrikes([trigger]);
      physicalStage.syncDjLoopState(synth.getActiveDjLoop());
      updateHud(status, 0.5, 0.45, 0.65, trigger.label);
    },
    onHoldLatch: (trigger, elementId) => {
      if (menuOpen) return;
      if (
        trigger.kind === 'dj' &&
        (trigger.sampleId === 'loop-house' || trigger.sampleId === 'loop-trap')
      ) {
        return;
      }
      latchedPads.set(elementId, trigger);
      physicalStage.syncLatchedElements(new Set(latchedPads.keys()));
    },
    onDoubleTap: (trigger, elementId) => {
      if (
        trigger.kind === 'dj' &&
        (trigger.sampleId === 'loop-house' || trigger.sampleId === 'loop-trap')
      ) {
        synth.stopDjLoop();
        physicalStage.syncDjLoopState(synth.getActiveDjLoop());
      }
      if (latchedPads.delete(elementId)) {
        physicalStage.syncLatchedElements(new Set(latchedPads.keys()));
      }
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
    const isFs = isStageFullscreen || Boolean(document.fullscreenElement);
    stageViewportEl.classList.toggle('is-cinema-fullscreen', isFs);
    fullscreenBtnEl.setAttribute('aria-pressed', isFs ? 'true' : 'false');
    fullscreenBtnEl.classList.toggle('is-active', isFs);
    fullscreenLabelEl.textContent = isFs ? 'Exit Full' : 'Fullscreen';
    radialMenu.setItemValue('rad-fullscreen', isFs ? 'Exit Full' : 'Fullscreen');
  }

  async function toggleFullscreen(forceNext?: boolean): Promise<void> {
    const currentlyFull = isStageFullscreen || Boolean(document.fullscreenElement);
    const nextFs = typeof forceNext === 'boolean' ? forceNext : !currentlyFull;
    isStageFullscreen = nextFs;
    syncFullscreenButton();

    try {
      if (nextFs) {
        if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen();
        }
        pendingNativeFullscreen = false;
      } else {
        pendingNativeFullscreen = false;
        if (document.fullscreenElement && document.exitFullscreen) {
          await document.exitFullscreen();
        }
      }
    } catch {
      // Finger-pointing (rAF) or voice activation hides HUD into Cinema Fullscreen immediately;
      // arm native OS fullscreen for next direct pointer/key gesture if allowed.
      pendingNativeFullscreen = nextFs;
    }
    syncFullscreenButton();
  }

  async function tryRequestFullscreen(): Promise<void> {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Auto-fullscreen requires user activation on initial load; header stays visible
    }
    syncFullscreenButton();
  }

  fullscreenBtnEl.addEventListener('click', () => {
    void toggleFullscreen();
  });
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) {
      isStageFullscreen = false;
    }
    syncFullscreenButton();
  });

  function applyMirroring(mirrored: boolean): void {
    isMirrored = mirrored;
    videoEl.classList.toggle('is-mirrored', mirrored);
    overlay.setMirrored(mirrored);
    radialMenu.setMirrored(mirrored);
    physicalStage.setMirrored(mirrored);
    mirrorToggleBtnEl.classList.toggle('is-active', mirrored);
    mirrorToggleBtnEl.setAttribute('aria-pressed', mirrored ? 'true' : 'false');
    mirrorToggleLabelEl.textContent = mirrored ? 'Mirror: On' : 'Mirror: Off';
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
      const clapRes = clapDetector.update(frame, menuOpen, nowMs);
      if (clapRes.toggled) {
        setMenuOpen(clapRes.nextMenuOpen);
      } else if (clapRes.firstClapArmed && !menuOpen) {
        cursorToggleLabelEl.textContent = 'Clap 1/2...';
      } else {
        cursorToggleLabelEl.textContent = menuOpen ? 'Menu: OPEN (Clap 1x)' : 'Menu: Clap 2x';
      }

      let hoveredCount = 0;
      let strikeCount = 0;
      let radialPointer = null;

      if (menuOpen) {
        // Strict Menu / Cursor Mode: instruments are silent; only radial options & flat-hand volume respond
        physicalStage.update(null, nowMs);
        const radialResult = radialMenu.update(frame, nowMs);
        radialPointer = radialResult.pointer;

        if (!radialResult.hoveredId) {
          const flatVolume = detectFlatHandVolumePercent(frame, false);
          if (flatVolume !== null && Math.abs(flatVolume - volumePercent) >= 2) {
            applyVolume(flatVolume);
          }
        }
      } else if (!latestTouchState.active) {
        const stageResult = physicalStage.update(frame, nowMs);
        hoveredCount = stageResult.hoveredIds.length;
        strikeCount = stageResult.strikes.length;

        if (strikeCount > 0) {
          const struckTriggers = stageResult.strikes.map((s) => s.trigger);
          beatLooper.recordTriggers(struckTriggers, nowMs);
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
        physicalStage.syncDjLoopState(synth.getActiveDjLoop());

        if (strikeCount > 0) {
          if (vrPulseTimeoutId !== null) window.clearTimeout(vrPulseTimeoutId);
          vrPulseTimeoutId = window.setTimeout(() => {
            synth.releaseAll();
          }, 240);
        }
      }

      const audioStatus = synth.getStatus();
      overlay.render(frame, audioStatus, {
        showHudBars: false,
        radialPointer
      });

      if (frame.isPresent) {
        const extraHands = frame.secondaryHands ?? [];
        const totalHands = 1 + extraHands.length;
        const anyTrigger = !menuOpen && strikeCount > 0;

        handednessPillEl.hidden = false;
        handednessLabelEl.textContent =
          totalHands > 1
            ? `${totalHands} Hands (${[frame.handedness, ...extraHands.map((h) => h.handedness)].join(' + ')})`
            : `${frame.handedness} Hand`;

        setStatus(
          anyTrigger ? 'live' : 'ready',
          menuOpen
            ? 'Radial Menu (Slide & Hold — Clap 1x to Play)'
            : strikeCount > 0
              ? 'Playing Instrument'
              : totalHands > 1
                ? '2 Hands Tracked'
                : 'Hand Tracked'
        );

        const fingerText = menuOpen
          ? 'Menu Mode (Muted)'
          : strikeCount > 0
            ? audioStatus.currentNoteLabel
            : hoveredCount > 0
              ? 'Over Key/Pad'
              : '10-Finger Play';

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
          setStatus(
            'ready',
            menuOpen ? 'Radial Menu Open' : isCameraRunning ? 'Scanning Hands' : 'Standby'
          );
          updateHud(
            audioStatus,
            0,
            0,
            0.35,
            menuOpen ? 'Menu Mode' : 'Show Hands'
          );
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
      if (menuOpen) return;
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
      applyMirroring(isMirrored);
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
    clapDetector.reset();
    setMenuOpen(false);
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
    updateHud(status, 0, 0, 0.35, '10-Finger Ready');
  }

  toggleBtnEl.addEventListener('click', () => {
    if (isCameraRunning) {
      stopStudio();
    } else {
      void startStudio();
    }
  });

  // Expose togglePitchMode cleanly if used via keyboard shortcut P
  window.addEventListener('keydown', (e) => {
    if (e.key === 'p' || e.key === 'P') {
      togglePitchMode();
    }
  });

  updateHud(synth.getStatus(), 0, 0, 0.35, '10-Finger Ready');

  // Auto-initialize full-screen physical instrument stage, audio, and 2-hand camera tracking on launch
  void startStudio();

  let hudRafId: number | null = null;
  const syncLoop = () => {
    const nowMs = performance.now();
    physicalStage.syncDjLoopState(synth.getActiveDjLoop());
    if (!menuOpen) {
      const dueHits = beatLooper.tick(nowMs);
      if (dueHits.length > 0) {
        synth.triggerPhysicalStrikes(dueHits);
      }
      if (latchedPads.size > 0) {
        const bpm = Math.max(60, synth.getStatus().bpm || 120);
        const beatIntervalMs = Math.max(250, Math.round(60000 / bpm));
        if (nowMs - lastLatchedPulseMs >= beatIntervalMs) {
          lastLatchedPulseMs = nowMs;
          synth.triggerPhysicalStrikes(Array.from(latchedPads.values()));
        }
      }
    }
    const musicAnalysis = backingTrack.getLiveMusicAnalysis();
    if (guidedCoach.isEnabled()) {
      if (musicAnalysis.active) {
        guidedCoach.syncStepIntervalMs(musicAnalysis.beatIntervalMs);
      }
      const guideState = guidedCoach.update(performance.now());
      physicalStage.applyGuidedState(guideState);
      guideTargetTextEl.textContent = guideState.isHitWindow
        ? `STRIKE ${guideState.targetLabel}!`
        : `NEXT: ${guideState.targetLabel} in ${guideState.countdownSeconds.toFixed(1)}s`;
      guideCountdownBarEl.style.width = `${Math.round(guideState.progressNorm * 100)}%`;
      guideJudgmentPillEl.textContent = guideState.lastJudgment;
      guideJudgmentPillEl.dataset.judgment = guideState.lastJudgment;
      guideAccuracyTextEl.textContent = `Acc: ${guideState.accuracyPercent}%`;
      guideScoreTextEl.textContent = `Score: ${guideState.score}`;
      guideStreakTextEl.textContent = `Streak: ${guideState.streak}`;
      const beatScale = 1 + musicAnalysis.energyNorm * 0.85;
      guideBeatDotEl.style.transform = `scale(${beatScale.toFixed(2)})`;
      guideBeatDotEl.style.boxShadow = `0 0 ${Math.round(4 + musicAnalysis.energyNorm * 14)}px #22d3ee`;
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
    voiceCommands.stop();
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

  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!refreshing) {
      refreshing = true;
      window.location.reload();
    }
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js')
      .then((reg) => reg.update().catch(() => {}))
      .catch(() => {
        // Optional in unsupported contexts
      });
  });
}

initStudio();
registerServiceWorker();
