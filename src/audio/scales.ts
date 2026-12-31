import type { PitchMode, ScaleName } from '../shared/contracts';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

const MIN_BPM = 55;
const MAX_BPM = 190;
const MIN_CUTOFF_HZ = 280;
const MAX_CUTOFF_HZ = 9500;

/**
 * Semitone intervals within one octave for each supported musical scale.
 */
export const SCALE_INTERVALS: Record<ScaleName, readonly number[]> = {
  'minor-pentatonic': [0, 3, 5, 7, 10],
  'major-pentatonic': [0, 2, 4, 7, 9],
  major: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};

/**
 * Scale-degree offsets applied when pinching with finger 2/3/4
 * so different fingers yield harmonic chord intervals inside the scale.
 */
const FINGER_SCALE_STEP_OFFSETS: Record<ScaleName, readonly number[]> = {
  'minor-pentatonic': [0, 0, 2, 3, 5],
  'major-pentatonic': [0, 0, 2, 3, 5],
  major: [0, 0, 2, 4, 6],
  dorian: [0, 0, 2, 4, 6],
  chromatic: [0, 0, 4, 7, 12],
};

/** Semitone offsets for finger 2/3/4 in continuous pitch-glide mode. */
const FINGER_GLIDE_SEMITONES: readonly number[] = [0, 0, 4, 7, 12];

/**
 * Clamps a numeric input into the normalized [0, 1] range.
 * Non-finite inputs safely resolve to 0.
 */
export function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  if (value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

/**
 * Converts a MIDI note number (may be fractional in glide mode) to frequency in Hz.
 * Uses equal temperament referenced to A4 (MIDI 69) = 440 Hz.
 */
export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Converts a MIDI note number to a scientific pitch label (e.g. 60 -> "C4").
 */
export function midiToNoteName(midi: number): string {
  const rounded = Math.round(midi);
  const noteIndex = ((rounded % 12) + 12) % 12;
  const octave = Math.floor(rounded / 12) - 1;
  return `${NOTE_NAMES[noteIndex]}${octave}`;
}

/**
 * Builds the sorted list of MIDI notes belonging to `scale` across
 * `[baseMidi, baseMidi + spanOctaves * 12]` inclusive.
 */
export function buildScaleMidiNotes(
  scale: ScaleName,
  baseMidi: number = 48,
  spanOctaves: number = 3,
): number[] {
  const intervals = SCALE_INTERVALS[scale];
  const maxMidi = baseMidi + spanOctaves * 12;
  const notes: number[] = [];

  for (let octave = 0; octave <= spanOctaves; octave++) {
    for (const semitone of intervals) {
      const midi = baseMidi + octave * 12 + semitone;
      if (midi <= maxMidi) {
        notes.push(midi);
      }
    }
  }

  return notes;
}

/**
 * Quantizes a normalized pitch [0..1] to a MIDI note in the given scale.
 * Pinching with finger 2 (middle), 3 (ring), or 4 (pinky) adds a subtle
 * harmonic interval offset within the active scale.
 */
export function quantizeNormToMidi(
  pitchNorm: number,
  scale: ScaleName,
  activeFingerIndex: number = 0,
  baseMidi: number = 48,
  spanOctaves: number = 3,
): number {
  const norm = clamp01(pitchNorm);
  const scaleNotes = buildScaleMidiNotes(scale, baseMidi, spanOctaves);
  if (scaleNotes.length === 0) {
    return baseMidi;
  }

  const baseIndex = Math.round(norm * (scaleNotes.length - 1));
  const fingerIdx = Math.max(0, Math.min(4, Math.round(activeFingerIndex)));
  const stepOffset = FINGER_SCALE_STEP_OFFSETS[scale][fingerIdx] ?? 0;
  const finalIndex = Math.min(scaleNotes.length - 1, baseIndex + stepOffset);

  return scaleNotes[finalIndex];
}

/**
 * Alias for `quantizeNormToMidi` for scale-quantized MIDI note lookup.
 */
export function quantizeNoteInScale(
  pitchNorm: number,
  scale: ScaleName,
  activeFingerIndex: number = 0,
  baseMidi: number = 48,
  spanOctaves: number = 3,
): number {
  return quantizeNormToMidi(pitchNorm, scale, activeFingerIndex, baseMidi, spanOctaves);
}

/**
 * Maps a normalized pitch [0..1] to frequency (Hz) and note label according to
 * `pitchMode` ('quantized' or 'glide') and `activeFingerIndex`.
 */
export function mapPitchToFrequency(
  pitchNorm: number,
  scale: ScaleName,
  pitchMode: PitchMode,
  activeFingerIndex: number = 0,
  baseMidi: number = 48,
  spanOctaves: number = 3,
): { frequencyHz: number; noteLabel: string } {
  if (pitchMode === 'glide') {
    const norm = clamp01(pitchNorm);
    const maxMidi = baseMidi + spanOctaves * 12;
    const fingerIdx = Math.max(0, Math.min(4, Math.round(activeFingerIndex)));
    const fingerOffset = FINGER_GLIDE_SEMITONES[fingerIdx] ?? 0;
    const continuousMidi = Math.min(maxMidi, baseMidi + norm * spanOctaves * 12 + fingerOffset);
    return {
      frequencyHz: midiToHz(continuousMidi),
      noteLabel: midiToNoteName(continuousMidi),
    };
  }

  const midi = quantizeNormToMidi(pitchNorm, scale, activeFingerIndex, baseMidi, spanOctaves);
  return {
    frequencyHz: midiToHz(midi),
    noteLabel: midiToNoteName(midi),
  };
}

/**
 * Maps normalized pace [0..1] linearly to [55..190] BPM.
 */
export function mapPaceToBpm(paceNorm: number): number {
  const norm = clamp01(paceNorm);
  return Math.round(MIN_BPM + norm * (MAX_BPM - MIN_BPM));
}

/**
 * Maps normalized tone/openness [0..1] to lowpass filter cutoff frequency [280..9500] Hz
 * using a perceptually uniform logarithmic curve.
 */
export function mapToneToCutoffHz(toneNorm: number): number {
  const norm = clamp01(toneNorm);
  return MIN_CUTOFF_HZ * Math.pow(MAX_CUTOFF_HZ / MIN_CUTOFF_HZ, norm);
}

export type DrumPiece = 'kick' | 'tom' | 'snare' | 'hihat';

/**
 * Maps finger selection (2=Snare, 3=Tom, 4=Hi-Hat) or vertical height zones
 * (0..1 -> Kick / Tom / Snare / Hi-Hat) to a Drum Kit voice and pitch target.
 */
export function selectDrumPiece(
  pitchNorm: number,
  activeFingerIndex: number = 0,
): { piece: DrumPiece; label: string; pitchHz: number } {
  const norm = clamp01(pitchNorm);

  if (activeFingerIndex === 2) {
    return { piece: 'snare', label: 'SNARE', pitchHz: 185 + norm * 55 };
  }
  if (activeFingerIndex === 3) {
    return { piece: 'tom', label: 'TOM', pitchHz: 95 + norm * 75 };
  }
  if (activeFingerIndex === 4) {
    return { piece: 'hihat', label: 'HI-HAT', pitchHz: 320 + norm * 280 };
  }

  if (norm < 0.28) {
    return { piece: 'kick', label: 'KICK', pitchHz: 48 + (norm / 0.28) * 28 };
  }
  if (norm < 0.55) {
    return {
      piece: 'tom',
      label: 'TOM',
      pitchHz: 95 + ((norm - 0.28) / 0.27) * 70,
    };
  }
  if (norm < 0.78) {
    return { piece: 'snare', label: 'SNARE', pitchHz: 190 + ((norm - 0.55) / 0.23) * 45 };
  }
  return {
    piece: 'hihat',
    label: 'HI-HAT',
    pitchHz: 340 + ((norm - 0.78) / 0.22) * 260,
  };
}

/**
 * Builds a 3-note Jazz voicing (root, 3rd/4th degree, 7th degree) within the
 * active scale so striking the VR Jazz Piano pad sounds rich and harmonic.
 */
export function getJazzChordNotes(
  pitchNorm: number,
  scale: ScaleName,
  baseMidi: number = 48,
): { notes: string[]; rootFrequencyHz: number; label: string } {
  const scaleNotes = buildScaleMidiNotes(scale, baseMidi, 3);
  if (scaleNotes.length === 0) {
    return { notes: ['C4', 'E4', 'B4'], rootFrequencyHz: midiToHz(60), label: 'Cmaj7' };
  }

  const norm = clamp01(pitchNorm);
  const maxRootIdx = Math.max(0, scaleNotes.length - 5);
  const rootIdx = Math.round(norm * maxRootIdx);
  const thirdIdx = Math.min(scaleNotes.length - 1, rootIdx + 2);
  const seventhIdx = Math.min(scaleNotes.length - 1, rootIdx + 4);

  const rootMidi = scaleNotes[rootIdx];
  const notes = Array.from(
    new Set([
      midiToNoteName(rootMidi),
      midiToNoteName(scaleNotes[thirdIdx]),
      midiToNoteName(scaleNotes[seventhIdx]),
    ]),
  );

  return {
    notes,
    rootFrequencyHz: midiToHz(rootMidi),
    label: `${midiToNoteName(rootMidi)} Jazz`,
  };
}
