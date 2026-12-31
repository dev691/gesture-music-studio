/**
 * Shared TypeScript contracts connecting the Gesture Vision pipeline,
 * Tone.js Audio Engine, and Cross-Platform UI.
 */

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

export type Handedness = 'Left' | 'Right' | 'Unknown';

export interface GestureFrame {
  /** Whether a hand is currently tracked in the frame. */
  isPresent: boolean;
  /** Left or Right hand classification. */
  handedness: Handedness;
  /** Smoothed 21 MediaPipe hand landmarks in normalized [0..1] image space. */
  landmarks: Point3D[];
  /** True when thumb-to-finger pinch is active (triggers/holds note or pulse). */
  triggerActive: boolean;
  /** Normalized pinch distance (lower = tighter pinch). */
  pinchRatio: number;
  /** Active pinched finger: 1=index, 2=middle, 3=ring, 4=pinky (0 if none). */
  activeFingerIndex: 0 | 1 | 2 | 3 | 4;
  /** Normalized pitch control [0..1] from hand vertical position (0=low, 1=high). */
  pitchNorm: number;
  /** Normalized pace/tempo control [0..1] from hand motion speed (0=slow, 1=fast). */
  paceNorm: number;
  /** Normalized tone/timbre control [0..1] from palm openness (0=dark/closed, 1=bright/open). */
  toneNorm: number;
  /** Frame timestamp in milliseconds. */
  timestampMs: number;
  /** Additional simultaneously tracked hands (when numHands > 1). */
  secondaryHands?: GestureFrame[];
}

export type InstrumentPreset =
  | 'dj-pad'
  | 'drum-jazz'
  | 'drum-kit'
  | 'electric-piano'
  | 'plucked-harp'
  | 'bass-lead'
  | 'warm-pad';

export type ScaleName =
  | 'minor-pentatonic'
  | 'major-pentatonic'
  | 'major'
  | 'dorian'
  | 'chromatic';

export type PitchMode = 'quantized' | 'glide';

export type DjPadSampleId =
  | '808-kick'
  | 'trap-snare'
  | 'club-clap'
  | 'hat-roll'
  | 'edm-stab'
  | 'acid-bass'
  | 'laser-fx'
  | 'drop-impact'
  | 'festival-lead'
  | 'bell-chop'
  | 'loop-house'
  | 'loop-trap';

export type PhysicalTriggerSpec =
  | { kind: 'drum'; piece: 'kick' | 'snare' | 'tom' | 'hihat' | 'crash' | 'ride'; pitchHz: number; label: string }
  | { kind: 'note'; preset: 'electric-piano' | 'plucked-harp' | 'bass-lead' | 'warm-pad'; notes: string[]; frequencyHz: number; label: string }
  | { kind: 'dj'; sampleId: DjPadSampleId; pitchHz: number; label: string };

export type StageMode = 'vr-stage' | 'air-synth';

export type VrInstrumentZoneId =
  | 'hihat'
  | 'snare'
  | 'tom'
  | 'kick'
  | 'jazz-piano'
  | 'jazz-bass'
  | 'harp-pluck'
  | 'warm-pad';

export type CameraFacingMode = 'user' | 'environment';

export interface AudioStatus {
  isAudioReady: boolean;
  isPlaying: boolean;
  currentNoteLabel: string;
  frequencyHz: number;
  bpm: number;
  cutoffHz: number;
}

export interface SynthConfig {
  preset: InstrumentPreset;
  scale: ScaleName;
  pitchMode: PitchMode;
  arpeggioPulse: boolean;
}
