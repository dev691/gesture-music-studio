import * as Tone from 'tone';

export type BackingTrackId = 'off' | 'lofi-chill' | 'jazz-swing' | 'synthwave';

export const BACKING_TRACKS: Array<{ id: BackingTrackId; label: string; bpm: number }> = [
  { id: 'off', label: 'Off', bpm: 100 },
  { id: 'lofi-chill', label: 'Lo-Fi Chill', bpm: 84 },
  { id: 'jazz-swing', label: 'Jazz Swing', bpm: 112 },
  { id: 'synthwave', label: 'Synthwave', bpm: 105 }
];

const LOFI_CHORDS: readonly string[][] = [
  ['D4', 'F4', 'A4', 'C5', 'E5'],
  ['G3', 'B3', 'F4', 'A4', 'E5'],
  ['C4', 'E4', 'G4', 'B4', 'D5'],
  ['A3', 'C#4', 'G4', 'C5', 'F5']
];
const LOFI_BASS = ['D2', 'G2', 'C2', 'A1'] as const;

const JAZZ_CHORDS: readonly string[][] = [
  ['D4', 'F4', 'A4', 'C5'],
  ['G3', 'B3', 'F4', 'A4'],
  ['C4', 'E4', 'G4', 'B4'],
  ['A3', 'C#4', 'G4', 'B4']
];
const JAZZ_WALKING_BASS = [
  'D2', 'F2', 'A2', 'C3',
  'G2', 'B2', 'D3', 'F2',
  'C2', 'E2', 'G2', 'A2',
  'A1', 'C#2', 'E2', 'G2'
] as const;

const SYNTHWAVE_CHORDS: readonly string[][] = [
  ['A3', 'C4', 'E4', 'G4'],
  ['F3', 'A3', 'C4', 'E4'],
  ['C4', 'E4', 'G4', 'B4'],
  ['G3', 'B3', 'D4', 'F#4']
];
const SYNTHWAVE_BASS = ['A1', 'A1', 'F1', 'F1', 'C2', 'C2', 'G1', 'G1'] as const;

/**
 * 100% local, zero-copyright procedural background music engine built on Tone.js.
 * Plays warm Lo-Fi, Jazz Swing, or Synthwave grooves behind live hand-gesture performance.
 */
export class BackingTrackEngine {
  private trackId: BackingTrackId = 'off';
  private volumeNorm = 0.8;
  private initialized = false;
  private disposed = false;

  private masterGain: Tone.Gain | null = null;
  private chordsSynth: Tone.PolySynth<Tone.FMSynth> | null = null;
  private bassSynth: Tone.MonoSynth | null = null;
  private hatSynth: Tone.MetalSynth | null = null;
  private kickSynth: Tone.MembraneSynth | null = null;
  private analyser: Tone.Analyser | null = null;
  private sequenceLoop: Tone.Loop | null = null;
  private step = 0;
  private lastBeatPerfMs = 0;
  private currentBpm = 100;

  public getTrackId(): BackingTrackId {
    return this.trackId;
  }

  public setVolume(volumeNorm: number): void {
    this.volumeNorm = Math.max(0, Math.min(1, volumeNorm));
    if (this.masterGain) {
      try {
        this.masterGain.gain.setTargetAtTime(0.32 * this.volumeNorm, Tone.now(), 0.03);
      } catch {
        // Ignore concurrent param overlap
      }
    }
  }

  public setTrack(trackId: BackingTrackId): void {
    this.trackId = trackId;
    if (this.disposed) return;

    if (trackId === 'off') {
      this.stop();
      return;
    }

    this.ensureGraph();
    const meta = BACKING_TRACKS.find((t) => t.id === trackId);
    if (meta) {
      this.currentBpm = meta.bpm;
      try {
        Tone.getTransport().bpm.setValueAtTime(meta.bpm, Tone.now());
      } catch {
        // Ignore concurrent param overlap
      }
    }
    this.start();
  }

  /**
   * Returns live song tempo, beat interval (2-beat groove), and real-time audio energy [0..1]
   * so GuidedCoach can synchronize targets and grade stroke timing against the live song.
   */
  public getLiveMusicAnalysis(): {
    active: boolean;
    bpm: number;
    beatIntervalMs: number;
    energyNorm: number;
    lastBeatPerfMs: number;
  } {
    const active = this.trackId !== 'off' && this.initialized;
    let energyNorm = 0;
    if (active && this.analyser) {
      const values = this.analyser.getValue();
      if (values instanceof Float32Array && values.length > 0) {
        let sumSq = 0;
        for (let i = 0; i < values.length; i += 1) {
          sumSq += values[i] * values[i];
        }
        const rms = Math.sqrt(sumSq / values.length);
        energyNorm = Math.min(1, rms * 4.5);
      }
    }
    const quarterMs = 60000 / Math.max(40, this.currentBpm);
    return {
      active,
      bpm: this.currentBpm,
      beatIntervalMs: Math.round(quarterMs * 2), // 2-beat groove step for comfortable air strikes
      energyNorm,
      lastBeatPerfMs: this.lastBeatPerfMs
    };
  }

  public start(): void {
    if (this.disposed || this.trackId === 'off') return;
    this.ensureGraph();
    const transport = Tone.getTransport();
    if (transport.state !== 'started') {
      transport.start();
    }
    if (this.sequenceLoop && this.sequenceLoop.state !== 'started') {
      this.step = 0;
      this.sequenceLoop.start(0);
    }
  }

  public stop(): void {
    if (this.sequenceLoop && this.sequenceLoop.state === 'started') {
      this.sequenceLoop.stop(0);
    }
    this.chordsSynth?.releaseAll(Tone.now());
    this.bassSynth?.triggerRelease(Tone.now());
    this.step = 0;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.stop();
    this.sequenceLoop?.dispose();
    this.chordsSynth?.dispose();
    this.bassSynth?.dispose();
    this.hatSynth?.dispose();
    this.kickSynth?.dispose();
    this.analyser?.dispose();
    this.masterGain?.dispose();
    this.sequenceLoop = null;
    this.chordsSynth = null;
    this.bassSynth = null;
    this.hatSynth = null;
    this.kickSynth = null;
    this.analyser = null;
    this.masterGain = null;
    this.initialized = false;
    this.disposed = true;
  }

  private ensureGraph(): void {
    if (this.initialized || this.disposed) return;

    this.masterGain = new Tone.Gain(0.32 * this.volumeNorm).toDestination();
    this.analyser = new Tone.Analyser('waveform', 128);
    this.masterGain.connect(this.analyser);

    this.chordsSynth = new Tone.PolySynth({
      voice: Tone.FMSynth,
      maxPolyphony: 8,
      options: {
        harmonicity: 2,
        modulationIndex: 2.2,
        envelope: { attack: 0.04, decay: 0.45, sustain: 0.4, release: 0.8 }
      }
    }).connect(this.masterGain);
    this.chordsSynth.volume.value = -10;

    this.bassSynth = new Tone.MonoSynth({
      oscillator: { type: 'triangle' },
      filter: { type: 'lowpass', frequency: 420 },
      envelope: { attack: 0.02, decay: 0.25, sustain: 0.55, release: 0.3 }
    }).connect(this.masterGain);
    this.bassSynth.volume.value = -8;

    this.kickSynth = new Tone.MembraneSynth({
      pitchDecay: 0.04,
      octaves: 4,
      envelope: { attack: 0.002, decay: 0.25, sustain: 0, release: 0.15 }
    }).connect(this.masterGain);
    this.kickSynth.volume.value = -11;

    this.hatSynth = new Tone.MetalSynth({
      envelope: { attack: 0.001, decay: 0.06, release: 0.02 },
      harmonicity: 5.1,
      modulationIndex: 24,
      resonance: 3400,
      octaves: 1.2
    }).connect(this.masterGain);
    this.hatSynth.volume.value = -18;

    this.sequenceLoop = new Tone.Loop((time) => {
      this.onTick(time);
    }, '8n');

    this.initialized = true;
  }

  private onTick(time: number): void {
    if (this.trackId === 'off' || !this.chordsSynth || !this.bassSynth) return;

    const currentStep = this.step;
    this.step = (this.step + 1) % 32;
    const barStep = currentStep % 8;
    const barIdx = Math.floor(currentStep / 8) % 4;
    if (barStep % 2 === 0) {
      this.lastBeatPerfMs = performance.now();
    }

    if (this.trackId === 'lofi-chill') {
      if (barStep === 0) {
        this.chordsSynth.triggerAttackRelease(LOFI_CHORDS[barIdx], '2n.', time, 0.5);
        this.bassSynth.triggerAttackRelease(LOFI_BASS[barIdx], '2n', time, 0.7);
      }
      if (barStep === 0 || barStep === 5) {
        this.kickSynth?.triggerAttackRelease(52, '8n', time, 0.65);
      }
      if (barStep % 2 === 1) {
        this.hatSynth?.triggerAttackRelease(420, '32n', time, 0.35);
      }
      return;
    }

    if (this.trackId === 'jazz-swing') {
      if (barStep === 0 || barStep === 3) {
        this.chordsSynth.triggerAttackRelease(JAZZ_CHORDS[barIdx], '4n', time, 0.48);
      }
      if (barStep % 2 === 0) {
        const walkIdx = barIdx * 4 + barStep / 2;
        this.bassSynth.triggerAttackRelease(
          JAZZ_WALKING_BASS[walkIdx % JAZZ_WALKING_BASS.length],
          '4n',
          time,
          0.75
        );
      }
      if (barStep % 2 === 0 || barStep === 3 || barStep === 7) {
        this.hatSynth?.triggerAttackRelease(520, '32n', time, barStep % 2 === 0 ? 0.48 : 0.3);
      }
      return;
    }

    if (this.trackId === 'synthwave') {
      if (barStep === 0) {
        this.chordsSynth.triggerAttackRelease(SYNTHWAVE_CHORDS[barIdx], '1n', time, 0.55);
      }
      const bassIdx = barIdx * 2 + (barStep >= 4 ? 1 : 0);
      this.bassSynth.triggerAttackRelease(
        SYNTHWAVE_BASS[bassIdx % SYNTHWAVE_BASS.length],
        '8n',
        time,
        0.72
      );
      if (barStep === 0 || barStep === 4) {
        this.kickSynth?.triggerAttackRelease(58, '8n', time, 0.72);
      }
      if (barStep % 2 === 1) {
        this.hatSynth?.triggerAttackRelease(480, '32n', time, 0.4);
      }
    }
  }
}
