import * as Tone from 'tone';
import type {
  AudioStatus,
  DjPadSampleId,
  GestureFrame,
  InstrumentPreset,
  PhysicalTriggerSpec,
  PitchMode,
  ScaleName,
  SynthConfig,
  VrInstrumentZoneId,
} from '../shared/contracts';
import {
  clamp01,
  getJazzChordNotes,
  mapPaceToBpm,
  mapPitchToFrequency,
  mapToneToCutoffHz,
  midiToHz,
  midiToNoteName,
  quantizeNormToMidi,
  selectDrumPiece,
  type DrumPiece,
} from './scales';

const REVERB_WET_MIN = 0.12;
const REVERB_WET_MAX = 0.48;
const ARP_RATIO_PATTERN = [1, 1.5, 2, 1.5] as const;

type PolyVoiceSynth =
  | Tone.PolySynth<Tone.Synth>
  | Tone.PolySynth<Tone.FMSynth>
  | Tone.PolySynth<Tone.MonoSynth>;
type GlideVoiceSynth = Tone.Synth | Tone.FMSynth | Tone.MonoSynth;

interface PresetVoicePair {
  poly: PolyVoiceSynth | Tone.MonoSynth;
  glide: GlideVoiceSynth;
}

interface DrumKitRig {
  kick: [Tone.MembraneSynth, Tone.MembraneSynth];
  tom: [Tone.MembraneSynth, Tone.MembraneSynth];
  snare: [Tone.NoiseSynth, Tone.NoiseSynth];
  hihat: [Tone.MetalSynth, Tone.MetalSynth];
  crash: Tone.MetalSynth;
  nextVoiceIdx: number;
}

const DEFAULT_CONFIG: SynthConfig = {
  preset: 'warm-pad',
  scale: 'minor-pentatonic',
  pitchMode: 'quantized',
  arpeggioPulse: false,
};

/**
 * Real-time Tone.js synthesis engine driven by normalized hand GestureFrame controls.
 * Routes all presets through a safe mobile master chain:
 * Lowpass Filter -> Convolution Reverb -> Limiter (-2 dB) -> Destination.
 */
export class SynthEngine {
  private config: SynthConfig;
  private isAudioReady = false;
  private isPlaying = false;
  private disposed = false;

  private masterGain: Tone.Gain | null = null;
  private masterFilter: Tone.Filter | null = null;
  private reverb: Tone.Reverb | null = null;
  private limiter: Tone.Limiter | null = null;
  private masterVolumeNorm = 0.8;
  private voices: Record<'warm-pad' | 'electric-piano' | 'plucked-harp' | 'bass-lead', PresetVoicePair> | null = null;
  private drumKit: DrumKitRig | null = null;
  private arpLoop: Tone.Loop | null = null;

  private activeQuantizedNotes: string[] = [];
  private isGlideVoiceActive = false;
  private arpStepIndex = 0;
  private activeArpFrequencies: number[] = [];
  private activeDrumSelections: Array<{ piece: DrumPiece; pitchHz: number }> = [];
  private lastDrumSignature = '';
  private djLoopMode: 'off' | 'house' | 'trap' = 'off';
  private djLoopStep = 0;
  private djLoopTimer: Tone.Loop | null = null;
  private laserSynth: Tone.Synth | null = null;
  private voiceNextTime = new Map<string, number>();
  private lastExpressionRampMs = 0;

  private currentNoteLabel = 'C4';
  private currentFrequencyHz = 261.6255653005986;
  private currentBpm = 120;
  private currentCutoffHz = 1800;
  private currentVelocity = 0.78;

  constructor(initialConfig: Partial<SynthConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...initialConfig };
  }

  /**
   * Returns a shallow copy of the current synthesizer configuration.
   */
  public getConfig(): SynthConfig {
    return { ...this.config };
  }

  /**
   * Updates one or more synthesizer configuration fields safely.
   */
  public setConfig(partial: Partial<SynthConfig>): void {
    const presetChanged = partial.preset !== undefined && partial.preset !== this.config.preset;
    const pitchModeChanged =
      partial.pitchMode !== undefined && partial.pitchMode !== this.config.pitchMode;
    const arpDisabled = partial.arpeggioPulse === false && this.config.arpeggioPulse;

    if (presetChanged || pitchModeChanged) {
      this.releaseAll();
    } else if (arpDisabled) {
      this.stopArpLoop();
    }

    this.config = { ...this.config, ...partial };
  }

  public setPreset(preset: InstrumentPreset): void {
    this.setConfig({ preset });
  }

  public setScale(scale: ScaleName): void {
    this.setConfig({ scale });
  }

  public setPitchMode(pitchMode: PitchMode): void {
    this.setConfig({ pitchMode });
  }

  public setArpeggioPulse(arpeggioPulse: boolean): void {
    this.setConfig({ arpeggioPulse });
  }

  public getVolumePercent(): number {
    return Math.round(this.masterVolumeNorm * 100);
  }

  public setVolumePercent(percent: number): number {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    this.masterVolumeNorm = clamped / 100;
    if (this.masterGain) {
      try {
        this.masterGain.gain.setTargetAtTime(this.masterVolumeNorm, Tone.now(), 0.03);
      } catch {
        // Ignore concurrent param overlap
      }
    }
    return clamped;
  }

  /**
   * Unlocks Web Audio on iOS Safari / Android Chrome inside a user gesture
   * and initializes the Tone.js master DSP chain and instrument voices.
   */
  public async unlockAudio(): Promise<void> {
    if (this.disposed) {
      return;
    }

    await Tone.start();
    const context = Tone.getContext();
    if (context.state !== 'running') {
      await context.resume();
    }

    this.ensureAudioGraph();
    if (this.reverb) {
      await this.reverb.ready;
    }

    this.isAudioReady = true;
  }

  /**
   * Returns true when Web Audio's AudioContext is actively running (not suspended).
   */
  public isContextRunning(): boolean {
    if (this.disposed) return false;
    try {
      return Tone.getContext().state === 'running';
    } catch {
      return false;
    }
  }

  /**
   * Processes a GestureFrame at frame rate, smoothly ramping DSP parameters
   * and triggering, gliding, pulsing, or releasing notes.
   */
  public updateFromGesture(frame: GestureFrame): AudioStatus {
    const allHands = [frame, ...(frame.secondaryHands ?? [])].filter((h) => h.isPresent);
    const triggeringHands = allHands.filter((h) => h.triggerActive);
    const primarySource = triggeringHands[0] ?? frame;

    const primaryPitch = mapPitchToFrequency(
      primarySource.pitchNorm,
      this.config.scale,
      this.config.pitchMode,
      primarySource.activeFingerIndex,
    );

    const secondaryPitch =
      triggeringHands.length > 1
        ? mapPitchToFrequency(
            triggeringHands[1].pitchNorm,
            this.config.scale,
            this.config.pitchMode,
            triggeringHands[1].activeFingerIndex,
          )
        : null;

    // When two hands are visible, combine hand motion for pace and palm spread for tone.
    const combinedPaceNorm =
      allHands.length > 1
        ? Math.max(...allHands.map((h) => clamp01(h.paceNorm)))
        : clamp01(frame.paceNorm);
    const combinedToneNorm =
      allHands.length > 1
        ? clamp01(
            allHands.reduce((acc, h) => acc + clamp01(h.toneNorm), 0) / allHands.length
          )
        : clamp01(frame.toneNorm);

    const bpm = mapPaceToBpm(combinedPaceNorm);
    const cutoffHz = mapToneToCutoffHz(combinedToneNorm);

    if (this.config.preset === 'drum-kit' || this.config.preset === 'drum-jazz') {
      return this.updateDrumKitFromGesture(
        allHands,
        triggeringHands,
        primarySource,
        bpm,
        cutoffHz,
        combinedToneNorm,
      );
    }

    const targetNotes = secondaryPitch
      ? Array.from(new Set([primaryPitch.noteLabel, secondaryPitch.noteLabel]))
      : [primaryPitch.noteLabel];
    const targetFrequencies = secondaryPitch
      ? [primaryPitch.frequencyHz, secondaryPitch.frequencyHz]
      : [primaryPitch.frequencyHz];

    this.currentFrequencyHz = primaryPitch.frequencyHz;
    this.currentNoteLabel =
      secondaryPitch && secondaryPitch.noteLabel !== primaryPitch.noteLabel
        ? `${primaryPitch.noteLabel}+${secondaryPitch.noteLabel}`
        : primaryPitch.noteLabel;
    this.currentBpm = bpm;
    this.currentCutoffHz = cutoffHz;
    this.currentVelocity = this.computeVelocity(primarySource.pinchRatio);
    this.activeArpFrequencies = targetFrequencies;

    if (!this.isAudioReady || this.disposed || !this.masterFilter || !this.reverb) {
      return this.getStatus();
    }

    this.applyExpressionSafely(combinedToneNorm, cutoffHz, bpm);
    this.applyTimbreModulation(combinedToneNorm, cutoffHz);

    if (allHands.length === 0 || triggeringHands.length === 0) {
      if (this.isPlaying) {
        this.releaseAll();
      }
      return this.getStatus();
    }

    if (this.config.arpeggioPulse) {
      this.releaseSustainedVoices();
      this.ensureArpLoopStarted();
      this.isPlaying = true;
      return this.getStatus();
    }

    this.stopArpLoop();

    if (this.config.pitchMode === 'glide') {
      this.driveGlideVoice(primaryPitch.frequencyHz);
    } else {
      this.driveQuantizedVoices(targetNotes);
    }

    this.isPlaying = true;
    return this.getStatus();
  }

  /**
   * Drives the synth engine from the fallback touch pad or manual UI triggers.
   */
  public triggerManualNote(
    pitchNorm: number,
    paceNorm: number,
    toneNorm: number,
    active: boolean,
    activeFingerIndex: 0 | 1 | 2 | 3 | 4 = 1,
  ): AudioStatus {
    const syntheticFrame: GestureFrame = {
      isPresent: active,
      handedness: 'Right',
      landmarks: [],
      triggerActive: active,
      pinchRatio: 0.25,
      activeFingerIndex,
      pitchNorm,
      paceNorm,
      toneNorm,
      timestampMs: Date.now(),
    };

    return this.updateFromGesture(syntheticFrame);
  }

  public getActiveDjLoop(): 'off' | 'house' | 'trap' {
    return this.djLoopMode;
  }

  public stopDjLoop(): void {
    this.djLoopMode = 'off';
    this.djLoopStep = 0;
    if (this.djLoopTimer && this.djLoopTimer.state === 'started') {
      this.djLoopTimer.stop(0);
    }
  }

  /**
   * Plays one or more physical on-screen instrument strikes (DJ pads, piano keys,
   * harp strings, bass frets, chord pads, or drum pieces) simultaneously.
   */
  public triggerPhysicalStrikes(
    strikes: PhysicalTriggerSpec[],
    expression?: { paceNorm: number; toneNorm: number },
  ): AudioStatus {
    const paceNorm = clamp01(expression?.paceNorm ?? 0.4);
    const toneNorm = clamp01(expression?.toneNorm ?? 0.6);
    const bpm = mapPaceToBpm(paceNorm);
    const cutoffHz = mapToneToCutoffHz(toneNorm);

    this.currentBpm = bpm;
    this.currentCutoffHz = cutoffHz;

    this.applyExpressionSafely(toneNorm, cutoffHz, bpm);

    if (strikes.length === 0) {
      return this.getStatus();
    }

    const labels: string[] = [];
    let latestFreqHz = this.currentFrequencyHz;
    const now = Tone.now();
    const canPlay =
      this.isAudioReady && !this.disposed && this.isContextRunning() && this.voices && this.drumKit;

    for (let i = 0; i < strikes.length; i += 1) {
      const strike = strikes[i];
      // Micro-stagger simultaneous strikes by 2ms so Tone.js never rejects identical start times
      const hitTime = now + i * 0.002;
      labels.push(strike.label);
      if (strike.kind === 'drum') {
        latestFreqHz = strike.pitchHz;
        if (canPlay) {
          this.triggerDrumHit(strike.piece, strike.pitchHz, hitTime, 0.9);
        }
      } else if (strike.kind === 'dj') {
        latestFreqHz = strike.pitchHz;
        if (canPlay) {
          this.triggerDjSample(strike.sampleId, hitTime);
        }
      } else {
        latestFreqHz = strike.frequencyHz;
        if (canPlay && this.voices) {
          const pair = this.voices[strike.preset];
          const duration = strike.preset === 'warm-pad' ? '2n' : '4n';
          const safeT = this.claimVoiceTime(`poly:${strike.preset}`, hitTime);
          try {
            if (pair.poly instanceof Tone.MonoSynth) {
              pair.poly.triggerAttackRelease(strike.notes[0] ?? 'C2', duration, safeT, 0.85);
            } else {
              pair.poly.triggerAttackRelease(strike.notes, duration, safeT, 0.8);
            }
          } catch {
            // Ignore overlapping Tone scheduler voice collision
          }
        }
      }
    }

    this.currentFrequencyHz = latestFreqHz;
    this.currentNoteLabel = labels.join(' + ');
    this.isPlaying = true;
    return this.getStatus();
  }

  /**
   * Triggers one or more on-screen VR instrument strikes (drums, jazz piano/bass, harp, pad)
   * simultaneously while modulating global Pitch, Pace (BPM), and Tone (Filter Hz).
   */
  public triggerVrZoneHits(
    hits: Array<{
      zoneId: VrInstrumentZoneId;
      pitchNorm: number;
      paceNorm: number;
      toneNorm: number;
    }>,
    expression?: { paceNorm: number; toneNorm: number },
  ): AudioStatus {
    const paceNorm = clamp01(expression?.paceNorm ?? hits[0]?.paceNorm ?? 0.35);
    const toneNorm = clamp01(expression?.toneNorm ?? hits[0]?.toneNorm ?? 0.55);
    const bpm = mapPaceToBpm(paceNorm);
    const cutoffHz = mapToneToCutoffHz(toneNorm);

    this.currentBpm = bpm;
    this.currentCutoffHz = cutoffHz;

    this.applyExpressionSafely(toneNorm, cutoffHz, bpm);

    if (hits.length === 0) {
      return this.getStatus();
    }

    const labels: string[] = [];
    let latestFreqHz = this.currentFrequencyHz;
    const now = Tone.now();
    const canPlay =
      this.isAudioReady && !this.disposed && this.isContextRunning() && this.voices && this.drumKit;

    for (const hit of hits) {
      const pNorm = clamp01(hit.pitchNorm);
      switch (hit.zoneId) {
        case 'kick': {
          const hz = 48 + pNorm * 28;
          labels.push('KICK');
          latestFreqHz = hz;
          if (canPlay) this.triggerDrumHit('kick', hz, now, 0.92);
          break;
        }
        case 'snare': {
          const hz = 195 + pNorm * 45;
          labels.push('SNARE');
          latestFreqHz = hz;
          if (canPlay) this.triggerDrumHit('snare', hz, now, 0.88);
          break;
        }
        case 'tom': {
          const hz = 95 + pNorm * 75;
          labels.push('TOM');
          latestFreqHz = hz;
          if (canPlay) this.triggerDrumHit('tom', hz, now, 0.88);
          break;
        }
        case 'hihat': {
          const hz = 340 + pNorm * 240;
          labels.push('HI-HAT');
          latestFreqHz = hz;
          if (canPlay) this.triggerDrumHit('hihat', hz, now, 0.82);
          break;
        }
        case 'jazz-piano': {
          const chord = getJazzChordNotes(pNorm, this.config.scale, 52);
          labels.push(chord.label);
          latestFreqHz = chord.rootFrequencyHz;
          if (canPlay && this.voices) {
            const poly = this.voices['electric-piano'].poly;
            if (!(poly instanceof Tone.MonoSynth)) {
              poly.triggerAttackRelease(chord.notes, '4n', now, 0.76);
            }
          }
          break;
        }
        case 'jazz-bass': {
          const bassMidi = quantizeNormToMidi(pNorm, this.config.scale, 0, 36, 1);
          const bassNote = midiToNoteName(bassMidi);
          labels.push(`Bass ${bassNote}`);
          latestFreqHz = midiToHz(bassMidi);
          if (canPlay && this.voices) {
            this.voices['bass-lead'].poly.triggerAttackRelease(bassNote, '4n', now, 0.85);
          }
          break;
        }
        case 'harp-pluck': {
          const { frequencyHz, noteLabel } = mapPitchToFrequency(
            pNorm,
            this.config.scale,
            'quantized',
            1,
          );
          labels.push(`Harp ${noteLabel}`);
          latestFreqHz = frequencyHz;
          if (canPlay && this.voices) {
            this.voices['plucked-harp'].poly.triggerAttackRelease(noteLabel, '4n', now, 0.85);
          }
          break;
        }
        case 'warm-pad': {
          const chord = getJazzChordNotes(pNorm, this.config.scale, 48);
          labels.push(`Pad ${chord.notes[0]}`);
          latestFreqHz = chord.rootFrequencyHz;
          if (canPlay && this.voices) {
            const poly = this.voices['warm-pad'].poly;
            if (!(poly instanceof Tone.MonoSynth)) {
              poly.triggerAttackRelease(chord.notes, '2n', now, 0.7);
            }
          }
          break;
        }
      }
    }

    this.currentFrequencyHz = latestFreqHz;
    this.currentNoteLabel = labels.join(' + ');
    this.isPlaying = true;
    return this.getStatus();
  }

  /**
   * Immediately stops any arpeggio loop and releases all active voices cleanly.
   */
  public releaseAll(): void {
    this.stopArpLoop();
    this.stopDjLoop();
    this.releaseSustainedVoices();
    this.isPlaying = false;
  }

  /**
   * Returns the latest AudioStatus snapshot for UI meters and readouts.
   */
  public getStatus(): AudioStatus {
    return {
      isAudioReady: this.isAudioReady,
      isPlaying: this.isPlaying,
      currentNoteLabel: this.currentNoteLabel,
      frequencyHz: this.currentFrequencyHz,
      bpm: this.currentBpm,
      cutoffHz: this.currentCutoffHz,
    };
  }

  /**
   * Releases all voices and disposes every Tone.js node and scheduled loop.
   */
  public dispose(): void {
    if (this.disposed) {
      return;
    }

    this.releaseAll();

    if (this.arpLoop) {
      this.arpLoop.dispose();
      this.arpLoop = null;
    }

    if (this.djLoopTimer) {
      this.djLoopTimer.dispose();
      this.djLoopTimer = null;
    }

    this.laserSynth?.dispose();
    this.laserSynth = null;

    if (this.voices) {
      const uniqueNodes = new Set<Tone.ToneAudioNode>();
      for (const pair of Object.values(this.voices)) {
        uniqueNodes.add(pair.poly);
        uniqueNodes.add(pair.glide);
      }
      uniqueNodes.forEach((node) => node.dispose());
      this.voices = null;
    }

    if (this.drumKit) {
      this.drumKit.kick.forEach((n) => n.dispose());
      this.drumKit.tom.forEach((n) => n.dispose());
      this.drumKit.snare.forEach((n) => n.dispose());
      this.drumKit.hihat.forEach((n) => n.dispose());
      this.drumKit.crash.dispose();
      this.drumKit = null;
    }

    this.masterFilter?.dispose();
    this.masterFilter = null;

    this.reverb?.dispose();
    this.reverb = null;

    this.limiter?.dispose();
    this.limiter = null;

    this.masterGain?.dispose();
    this.masterGain = null;

    this.voiceNextTime.clear();
    this.isAudioReady = false;
    this.isPlaying = false;
    this.disposed = true;
  }

  private ensureAudioGraph(): void {
    if (this.voices && this.masterGain && this.masterFilter && this.reverb && this.limiter) {
      return;
    }

    this.masterGain = new Tone.Gain(this.masterVolumeNorm).connect(Tone.getDestination());
    this.limiter = new Tone.Limiter(-2).connect(this.masterGain);
    this.reverb = new Tone.Reverb({
      decay: 2.2,
      preDelay: 0.02,
      wet: 0.24,
    }).connect(this.limiter);
    this.masterFilter = new Tone.Filter({
      frequency: this.currentCutoffHz,
      type: 'lowpass',
      rolloff: -12,
      Q: 1.1,
    }).connect(this.reverb);

    const warmPadPoly = new Tone.PolySynth({
      voice: Tone.Synth,
      maxPolyphony: 12,
      options: {
        oscillator: {
          type: 'fatsawtooth',
          count: 3,
          spread: 24,
        },
        envelope: {
          attack: 0.24,
          decay: 0.45,
          sustain: 0.72,
          release: 1.2,
        },
      },
    }).connect(this.masterFilter);
    warmPadPoly.volume.value = -8;

    const warmPadGlide = new Tone.Synth({
      oscillator: {
        type: 'fatsawtooth',
        count: 3,
        spread: 20,
      },
      envelope: {
        attack: 0.22,
        decay: 0.4,
        sustain: 0.72,
        release: 1.0,
      },
      portamento: 0.05,
    }).connect(this.masterFilter);
    warmPadGlide.volume.value = -8;

    const electricPianoPoly = new Tone.PolySynth({
      voice: Tone.FMSynth,
      maxPolyphony: 12,
      options: {
        harmonicity: 3.01,
        modulationIndex: 6,
        oscillator: { type: 'sine' },
        envelope: {
          attack: 0.012,
          decay: 0.5,
          sustain: 0.35,
          release: 0.65,
        },
        modulation: { type: 'sine' },
        modulationEnvelope: {
          attack: 0.01,
          decay: 0.35,
          sustain: 0.15,
          release: 0.4,
        },
      },
    }).connect(this.masterFilter);
    electricPianoPoly.volume.value = -6;

    const electricPianoGlide = new Tone.FMSynth({
      harmonicity: 3.01,
      modulationIndex: 6,
      oscillator: { type: 'sine' },
      envelope: {
        attack: 0.012,
        decay: 0.5,
        sustain: 0.35,
        release: 0.65,
      },
      modulation: { type: 'sine' },
      modulationEnvelope: {
        attack: 0.01,
        decay: 0.35,
        sustain: 0.15,
        release: 0.4,
      },
      portamento: 0.04,
    }).connect(this.masterFilter);
    electricPianoGlide.volume.value = -6;

    const pluckedHarpPoly = new Tone.PolySynth({
      voice: Tone.Synth,
      maxPolyphony: 12,
      options: {
        oscillator: { type: 'triangle4' },
        envelope: {
          attack: 0.005,
          decay: 0.65,
          sustain: 0.08,
          release: 0.85,
        },
      },
    }).connect(this.masterFilter);
    pluckedHarpPoly.volume.value = -5;

    const pluckedHarpGlide = new Tone.Synth({
      oscillator: { type: 'triangle4' },
      envelope: {
        attack: 0.005,
        decay: 0.65,
        sustain: 0.08,
        release: 0.85,
      },
      portamento: 0.03,
    }).connect(this.masterFilter);
    pluckedHarpGlide.volume.value = -5;

    const bassLeadPoly = new Tone.PolySynth({
      voice: Tone.MonoSynth,
      maxPolyphony: 8,
      options: {
        oscillator: { type: 'sawtooth' },
        filter: {
          Q: 2.5,
          type: 'lowpass',
          rolloff: -24,
        },
        envelope: {
          attack: 0.015,
          decay: 0.25,
          sustain: 0.65,
          release: 0.35,
        },
        filterEnvelope: {
          attack: 0.01,
          decay: 0.22,
          sustain: 0.4,
          release: 0.3,
          baseFrequency: 180,
          octaves: 3.2,
        },
      },
    }).connect(this.masterFilter);
    bassLeadPoly.volume.value = -7;

    const bassLeadGlide = new Tone.MonoSynth({
      oscillator: { type: 'sawtooth' },
      filter: {
        Q: 2.5,
        type: 'lowpass',
        rolloff: -24,
      },
      envelope: {
        attack: 0.015,
        decay: 0.25,
        sustain: 0.65,
        release: 0.35,
      },
      filterEnvelope: {
        attack: 0.01,
        decay: 0.22,
        sustain: 0.4,
        release: 0.3,
        baseFrequency: 180,
        octaves: 3.2,
      },
      portamento: 0.04,
    }).connect(this.masterFilter);
    bassLeadGlide.volume.value = -7;

    this.voices = {
      'warm-pad': { poly: warmPadPoly, glide: warmPadGlide },
      'electric-piano': { poly: electricPianoPoly, glide: electricPianoGlide },
      'plucked-harp': { poly: pluckedHarpPoly, glide: pluckedHarpGlide },
      'bass-lead': { poly: bassLeadPoly, glide: bassLeadGlide },
    };

    const makeKick = () => {
      const s = new Tone.MembraneSynth({
        pitchDecay: 0.05,
        octaves: 5,
        oscillator: { type: 'sine' },
        envelope: { attack: 0.002, decay: 0.35, sustain: 0.01, release: 0.25 },
      }).connect(this.masterFilter!);
      s.volume.value = -2;
      return s;
    };

    const makeTom = () => {
      const s = new Tone.MembraneSynth({
        pitchDecay: 0.04,
        octaves: 3,
        oscillator: { type: 'triangle' },
        envelope: { attack: 0.003, decay: 0.28, sustain: 0.02, release: 0.2 },
      }).connect(this.masterFilter!);
      s.volume.value = -4;
      return s;
    };

    const makeSnare = () => {
      const s = new Tone.NoiseSynth({
        noise: { type: 'white' },
        envelope: { attack: 0.001, decay: 0.18, sustain: 0 },
      }).connect(this.masterFilter!);
      s.volume.value = -6;
      return s;
    };

    const makeHat = () => {
      const s = new Tone.MetalSynth({
        envelope: { attack: 0.001, decay: 0.09, release: 0.04 },
        harmonicity: 5.1,
        modulationIndex: 32,
        resonance: 3800,
        octaves: 1.5,
      }).connect(this.masterFilter!);
      s.volume.value = -10;
      return s;
    };

    const crash = new Tone.MetalSynth({
      envelope: { attack: 0.002, decay: 0.42, release: 0.2 },
      harmonicity: 5.6,
      modulationIndex: 38,
      resonance: 4600,
      octaves: 1.8,
    }).connect(this.masterFilter!);
    crash.volume.value = -9;

    this.drumKit = {
      kick: [makeKick(), makeKick()],
      tom: [makeTom(), makeTom()],
      snare: [makeSnare(), makeSnare()],
      hihat: [makeHat(), makeHat()],
      crash,
      nextVoiceIdx: 0,
    };

    this.arpLoop = new Tone.Loop((time) => {
      this.onArpTick(time);
    }, '8n');

    this.laserSynth = new Tone.Synth({
      oscillator: { type: 'sawtooth' },
      envelope: { attack: 0.004, decay: 0.24, sustain: 0, release: 0.1 },
    }).connect(this.masterFilter);
    this.laserSynth.volume.value = -7;

    this.djLoopTimer = new Tone.Loop((time) => {
      this.onDjLoopTick(time);
    }, '16n');
  }

  private getActivePair(): PresetVoicePair | null {
    if (
      !this.voices ||
      this.config.preset === 'drum-kit' ||
      this.config.preset === 'drum-jazz' ||
      this.config.preset === 'dj-pad'
    ) {
      return null;
    }
    return this.voices[this.config.preset];
  }

  private triggerDjSample(sampleId: DjPadSampleId, hitTime: number): void {
    switch (sampleId) {
      case '808-kick':
        this.triggerDrumHit('kick', 46, hitTime, 0.96);
        break;
      case 'trap-snare':
        this.triggerDrumHit('snare', 220, hitTime, 0.9);
        this.triggerDrumHit('tom', 170, hitTime, 0.55);
        break;
      case 'club-clap':
        this.triggerDrumHit('snare', 260, hitTime, 0.72);
        this.triggerDrumHit('snare', 260, hitTime + 0.014, 0.65);
        this.triggerDrumHit('snare', 260, hitTime + 0.028, 0.85);
        break;
      case 'hat-roll':
        this.triggerDrumHit('hihat', 460, hitTime, 0.75);
        this.triggerDrumHit('hihat', 520, hitTime + 0.055, 0.68);
        this.triggerDrumHit('hihat', 580, hitTime + 0.11, 0.82);
        break;
      case 'edm-stab': {
        const chord = getJazzChordNotes(0.45, this.config.scale, 60);
        const poly = this.voices?.['warm-pad'].poly;
        if (poly && !(poly instanceof Tone.MonoSynth)) {
          const safeT = this.claimVoiceTime('dj:edm-stab', hitTime);
          try {
            poly.triggerAttackRelease(chord.notes, '8n', safeT, 0.88);
          } catch {
            // Ignore voice contention
          }
        }
        break;
      }
      case 'acid-bass': {
        const poly = this.voices?.['bass-lead'].poly;
        if (poly) {
          const safeT = this.claimVoiceTime('dj:acid-bass', hitTime);
          try {
            poly.triggerAttackRelease('C2', '8n', safeT, 0.92);
          } catch {
            // Ignore voice contention
          }
        }
        break;
      }
      case 'laser-fx':
        if (this.laserSynth) {
          const safeT = this.claimVoiceTime('dj:laser-fx', hitTime);
          try {
            this.laserSynth.frequency.cancelScheduledValues(safeT);
            this.laserSynth.triggerAttackRelease(1350, '8n', safeT, 0.75);
            this.laserSynth.frequency.exponentialRampTo(120, 0.16, safeT + 0.005);
          } catch {
            // Ignore rapid ramp overlap
          }
        }
        break;
      case 'drop-impact':
        this.triggerDrumHit('kick', 42, hitTime, 1);
        this.triggerDrumHit('crash', 560, hitTime, 0.9);
        break;
      case 'festival-lead': {
        const lead = mapPitchToFrequency(0.65, this.config.scale, 'quantized', 1, 60, 2);
        const poly = this.voices?.['warm-pad'].poly;
        if (poly && !(poly instanceof Tone.MonoSynth)) {
          const safeT = this.claimVoiceTime('dj:festival-lead', hitTime);
          try {
            poly.triggerAttackRelease(lead.noteLabel, '8n', safeT, 0.86);
          } catch {
            // Ignore voice contention
          }
        }
        break;
      }
      case 'bell-chop': {
        const poly = this.voices?.['electric-piano'].poly;
        if (poly && !(poly instanceof Tone.MonoSynth)) {
          const safeT = this.claimVoiceTime('dj:bell-chop', hitTime);
          try {
            poly.triggerAttackRelease(['G4', 'D5'], '16n', safeT, 0.84);
          } catch {
            // Ignore voice contention
          }
        }
        break;
      }
      case 'loop-house':
        this.startDjLoop('house');
        break;
      case 'loop-trap':
        this.startDjLoop('trap');
        break;
    }
  }

  private startDjLoop(target: 'house' | 'trap'): void {
    this.djLoopMode = target;
    this.djLoopStep = 0;
    const transport = Tone.getTransport();
    if (transport.state !== 'started') {
      transport.start();
    }
    if (this.djLoopTimer && this.djLoopTimer.state !== 'started') {
      this.djLoopTimer.start(0);
    }
  }

  private onDjLoopTick(time: number): void {
    if (this.djLoopMode === 'off' || !this.drumKit) return;
    const step = this.djLoopStep % 16;
    this.djLoopStep = (this.djLoopStep + 1) % 16;

    if (this.djLoopMode === 'house') {
      if (step % 4 === 0) this.triggerDrumHit('kick', 50, time, 0.88);
      if (step === 4 || step === 12) this.triggerDrumHit('snare', 220, time, 0.72);
      if (step % 4 === 2) this.triggerDrumHit('hihat', 480, time, 0.65);
      return;
    }

    if (this.djLoopMode === 'trap') {
      if (step === 0 || step === 6 || step === 10) this.triggerDrumHit('kick', 45, time, 0.92);
      if (step === 8) this.triggerDrumHit('snare', 210, time, 0.86);
      if (step % 2 === 0 || step === 13 || step === 15) {
        this.triggerDrumHit('hihat', 540, time, step >= 12 ? 0.74 : 0.45);
      }
    }
  }

  private updateDrumKitFromGesture(
    allHands: GestureFrame[],
    triggeringHands: GestureFrame[],
    primarySource: GestureFrame,
    bpm: number,
    cutoffHz: number,
    toneNorm: number,
  ): AudioStatus {
    const primaryDrum = selectDrumPiece(
      primarySource.pitchNorm,
      primarySource.activeFingerIndex,
    );
    const secondaryDrum =
      triggeringHands.length > 1
        ? selectDrumPiece(
            triggeringHands[1].pitchNorm,
            triggeringHands[1].activeFingerIndex,
          )
        : null;

    this.currentFrequencyHz = primaryDrum.pitchHz;
    this.currentNoteLabel =
      secondaryDrum && secondaryDrum.label !== primaryDrum.label
        ? `${primaryDrum.label}+${secondaryDrum.label}`
        : primaryDrum.label;
    this.currentBpm = bpm;
    this.currentCutoffHz = cutoffHz;
    this.currentVelocity = this.computeVelocity(primarySource.pinchRatio);

    const selections = secondaryDrum
      ? [
          { piece: primaryDrum.piece, pitchHz: primaryDrum.pitchHz },
          { piece: secondaryDrum.piece, pitchHz: secondaryDrum.pitchHz },
        ]
      : [{ piece: primaryDrum.piece, pitchHz: primaryDrum.pitchHz }];
    this.activeDrumSelections = selections;

    if (!this.isAudioReady || this.disposed || !this.masterFilter || !this.reverb) {
      return this.getStatus();
    }

    this.applyExpressionSafely(toneNorm, cutoffHz, bpm);

    if (allHands.length === 0 || triggeringHands.length === 0) {
      if (this.isPlaying) {
        this.releaseAll();
      }
      this.lastDrumSignature = '';
      return this.getStatus();
    }

    if (this.config.arpeggioPulse) {
      this.releaseSustainedVoices();
      this.ensureArpLoopStarted();
      this.isPlaying = true;
      return this.getStatus();
    }

    this.stopArpLoop();
    const signature = selections.map((s) => s.piece).join('+');
    if (signature !== this.lastDrumSignature) {
      const now = Tone.now();
      selections.forEach((sel, idx) => {
        this.triggerDrumHit(sel.piece, sel.pitchHz, now + idx * 0.002, this.currentVelocity);
      });
      this.lastDrumSignature = signature;
    }

    this.isPlaying = true;
    return this.getStatus();
  }

  private claimVoiceTime(voiceKey: string, requested = Tone.now()): number {
    const base = Number.isFinite(requested) ? requested : Tone.now();
    const floor = Math.max(Tone.now() + 0.002, base);
    const prev = this.voiceNextTime.get(voiceKey) ?? -Infinity;
    const safe = floor <= prev ? prev + 0.015 : floor;
    this.voiceNextTime.set(voiceKey, safe);
    return safe;
  }

  private triggerDrumHit(
    piece: DrumPiece | 'crash' | 'ride',
    pitchHz: number,
    time: number,
    velocity: number,
  ): void {
    if (!this.drumKit) return;
    const slot = this.drumKit.nextVoiceIdx % 2;
    this.drumKit.nextVoiceIdx = (this.drumKit.nextVoiceIdx + 1) % 2;
    const safeT = this.claimVoiceTime(`${piece}:${slot}`, time);

    try {
      switch (piece) {
        case 'kick':
          this.drumKit.kick[slot].triggerAttackRelease(pitchHz, '8n', safeT, velocity);
          break;
        case 'tom':
          this.drumKit.tom[slot].triggerAttackRelease(pitchHz, '8n', safeT, velocity);
          break;
        case 'snare':
          this.drumKit.snare[slot].triggerAttackRelease('16n', safeT, velocity);
          break;
        case 'hihat':
        case 'ride':
          this.drumKit.hihat[slot].triggerAttackRelease(pitchHz, '32n', safeT, velocity * 0.85);
          break;
        case 'crash':
          this.drumKit.crash.triggerAttackRelease(pitchHz, '8n', safeT, velocity * 0.85);
          break;
      }
    } catch {
      // Guard against rare WebAudio/Tone scheduler overlaps
    }
  }

  private applyExpressionSafely(toneNorm: number, cutoffHz: number, bpm: number): void {
    if (!this.isAudioReady || this.disposed || !this.masterFilter || !this.reverb) {
      return;
    }
    const nowMs = performance.now();
    if (nowMs - this.lastExpressionRampMs < 45) {
      return;
    }
    this.lastExpressionRampMs = nowMs;
    const reverbWet = REVERB_WET_MIN + clamp01(toneNorm) * (REVERB_WET_MAX - REVERB_WET_MIN);
    try {
      const now = Tone.now();
      this.masterFilter.frequency.setTargetAtTime(cutoffHz, now, 0.03);
      this.reverb.wet.setTargetAtTime(reverbWet, now, 0.03);
      Tone.getTransport().bpm.setValueAtTime(bpm, now);
    } catch {
      // Guard against concurrent Tone Param timeline collisions
    }
  }

  private applyTimbreModulation(toneNorm: number, cutoffHz: number): void {
    const pair = this.getActivePair();
    if (!pair) {
      return;
    }

    try {
      const now = Tone.now();
      if (this.config.preset === 'bass-lead' && pair.glide instanceof Tone.MonoSynth) {
        pair.glide.filter.frequency.setTargetAtTime(Math.max(180, cutoffHz * 0.85), now, 0.03);
      } else if (this.config.preset === 'electric-piano' && pair.glide instanceof Tone.FMSynth) {
        pair.glide.modulationIndex.factor.setTargetAtTime(3 + toneNorm * 9, now, 0.03);
      }
    } catch {
      // Guard against concurrent Tone Param timeline collisions
    }
  }

  private driveQuantizedVoices(noteLabels: string[]): void {
    const pair = this.getActivePair();
    if (!pair || noteLabels.length === 0) {
      return;
    }

    // Ensure glide voice is silenced when returning to quantized mode
    if (this.isGlideVoiceActive) {
      pair.glide.triggerRelease(Tone.now());
      this.isGlideVoiceActive = false;
    }

    const now = Tone.now();
    if (pair.poly instanceof Tone.MonoSynth) {
      const targetNote = noteLabels[0];
      if (this.activeQuantizedNotes.length === 0) {
        pair.poly.triggerAttack(targetNote, now, this.currentVelocity);
      } else if (this.activeQuantizedNotes[0] !== targetNote) {
        pair.poly.setNote(targetNote, now);
      }
      this.activeQuantizedNotes = [targetNote];
      return;
    }

    const targetSet = new Set(noteLabels);
    const prevSet = new Set(this.activeQuantizedNotes);

    const toRelease = this.activeQuantizedNotes.filter((n) => !targetSet.has(n));
    const toAttack = noteLabels.filter((n) => !prevSet.has(n));

    if (toRelease.length > 0) {
      pair.poly.triggerRelease(toRelease, now);
    }
    if (toAttack.length > 0) {
      pair.poly.triggerAttack(toAttack, now, this.currentVelocity);
    }
    this.activeQuantizedNotes = [...noteLabels];
  }

  private driveGlideVoice(frequencyHz: number): void {
    const pair = this.getActivePair();
    if (!pair) {
      return;
    }

    if (this.activeQuantizedNotes.length > 0) {
      if (pair.poly instanceof Tone.MonoSynth) {
        // MonoSynth shares poly and glide instances; transition seamlessly
        this.activeQuantizedNotes = [];
        this.isGlideVoiceActive = true;
      } else {
        pair.poly.triggerRelease(this.activeQuantizedNotes, Tone.now());
        this.activeQuantizedNotes = [];
      }
    }

    const now = Tone.now();
    if (!this.isGlideVoiceActive) {
      pair.glide.triggerAttack(frequencyHz, now, this.currentVelocity);
      this.isGlideVoiceActive = true;
    } else {
      try {
        pair.glide.frequency.setTargetAtTime(frequencyHz, now, 0.02);
      } catch {
        // Guard against glide Param timeline collision
      }
    }
  }

  private ensureArpLoopStarted(): void {
    if (!this.arpLoop) {
      return;
    }

    const transport = Tone.getTransport();
    if (transport.state !== 'started') {
      transport.start();
    }
    if (this.arpLoop.state !== 'started') {
      this.arpStepIndex = 0;
      this.arpLoop.start(0);
    }
  }

  private stopArpLoop(): void {
    if (this.arpLoop && this.arpLoop.state === 'started') {
      this.arpLoop.stop(0);
    }
    this.arpStepIndex = 0;
  }

  private onArpTick(time: number): void {
    if (!this.isPlaying) {
      return;
    }

    if (this.config.preset === 'drum-kit') {
      const hits =
        this.activeDrumSelections.length > 0
          ? this.activeDrumSelections
          : [{ piece: 'kick' as DrumPiece, pitchHz: 58 }];
      const primaryHit = hits[0];
      const step = this.arpStepIndex % 4;
      this.arpStepIndex = (this.arpStepIndex + 1) % 4;

      // Groove: active hand drum on downbeats/accents + crisp hi-hat/snare subdivisions
      if (step === 0 || step === 2) {
        for (const h of hits) {
          this.triggerDrumHit(h.piece, h.pitchHz, time, this.currentVelocity);
        }
      } else {
        const fillPiece: DrumPiece = primaryHit.piece === 'hihat' ? 'kick' : 'hihat';
        const fillPitch = fillPiece === 'kick' ? 56 : 420;
        this.triggerDrumHit(fillPiece, fillPitch, time, this.currentVelocity * 0.72);
      }
      return;
    }

    const pair = this.getActivePair();
    if (!pair) {
      return;
    }

    const baseFreqs =
      this.activeArpFrequencies.length > 0
        ? this.activeArpFrequencies
        : [this.currentFrequencyHz];
    const baseFreq = baseFreqs[this.arpStepIndex % baseFreqs.length];
    const ratio = ARP_RATIO_PATTERN[this.arpStepIndex % ARP_RATIO_PATTERN.length];
    this.arpStepIndex = (this.arpStepIndex + 1) % ARP_RATIO_PATTERN.length;
    const stepFrequencyHz = baseFreq * ratio;

    pair.poly.triggerAttackRelease(stepFrequencyHz, '16n', time, this.currentVelocity);
  }

  private releaseSustainedVoices(): void {
    if (!this.voices) {
      this.activeQuantizedNotes = [];
      this.isGlideVoiceActive = false;
      return;
    }

    const now = Tone.now();
    for (const pair of Object.values(this.voices)) {
      if (pair.poly instanceof Tone.MonoSynth) {
        pair.poly.triggerRelease(now);
      } else {
        pair.poly.releaseAll(now);
      }
      if (!(pair.glide instanceof Tone.MonoSynth)) {
        pair.glide.triggerRelease(now);
      }
    }

    this.activeQuantizedNotes = [];
    this.isGlideVoiceActive = false;
  }

  private computeVelocity(pinchRatio: number): number {
    if (!Number.isFinite(pinchRatio)) {
      return 0.78;
    }
    const tightness = 1 - clamp01(pinchRatio);
    return 0.55 + tightness * 0.38;
  }
}

export { SynthEngine as GestureSynthEngine };
