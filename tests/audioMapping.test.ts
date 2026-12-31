import { describe, expect, it } from 'vitest';
import type { ScaleName } from '../src/shared/contracts';
import {
  SCALE_INTERVALS,
  buildScaleMidiNotes,
  clamp01,
  getJazzChordNotes,
  mapPaceToBpm,
  mapPitchToFrequency,
  mapToneToCutoffHz,
  midiToHz,
  midiToNoteName,
  quantizeNormToMidi,
  quantizeNoteInScale,
  selectDrumPiece,
} from '../src/audio/scales';

const ALL_SCALES: ScaleName[] = [
  'minor-pentatonic',
  'major-pentatonic',
  'major',
  'dorian',
  'chromatic',
];

describe('scales & audio mapping helpers', () => {
  describe('clamp01', () => {
    it('clamps out-of-range and non-finite values safely', () => {
      expect(clamp01(-1)).toBe(0);
      expect(clamp01(0)).toBe(0);
      expect(clamp01(0.42)).toBe(0.42);
      expect(clamp01(1)).toBe(1);
      expect(clamp01(2.5)).toBe(1);
      expect(clamp01(Number.NaN)).toBe(0);
      expect(clamp01(Number.POSITIVE_INFINITY)).toBe(0);
    });
  });

  describe('midiToHz and midiToNoteName', () => {
    it('converts standard reference MIDI notes to Hz and scientific labels', () => {
      expect(midiToHz(69)).toBeCloseTo(440, 6);
      expect(midiToHz(60)).toBeCloseTo(261.625565, 4);
      expect(midiToHz(48)).toBeCloseTo(130.812783, 4);

      expect(midiToNoteName(60)).toBe('C4');
      expect(midiToNoteName(61)).toBe('C#4');
      expect(midiToNoteName(69)).toBe('A4');
      expect(midiToNoteName(48)).toBe('C3');
      expect(midiToNoteName(84)).toBe('C6');
    });
  });

  describe('scale quantization across all 5 scales', () => {
    it.each(ALL_SCALES)(
      'quantizes normalized pitch strictly onto valid %s scale degrees',
      (scale) => {
        const intervals = SCALE_INTERVALS[scale];
        const baseMidi = 48;
        const spanOctaves = 3;
        const maxMidi = baseMidi + spanOctaves * 12;

        expect(quantizeNormToMidi(0, scale, 0, baseMidi, spanOctaves)).toBe(baseMidi);
        expect(quantizeNormToMidi(1, scale, 0, baseMidi, spanOctaves)).toBe(maxMidi);

        let previousMidi = -Infinity;
        for (let step = 0; step <= 40; step++) {
          const pitchNorm = step / 40;
          const midi = quantizeNormToMidi(pitchNorm, scale, 0, baseMidi, spanOctaves);
          expect(midi).toBeGreaterThanOrEqual(baseMidi);
          expect(midi).toBeLessThanOrEqual(maxMidi);
          expect(midi).toBeGreaterThanOrEqual(previousMidi);
          expect(intervals).toContain((midi - baseMidi) % 12);
          previousMidi = midi;
        }
      },
    );

    it('exports quantizeNoteInScale consistent with quantizeNormToMidi', () => {
      for (const scale of ALL_SCALES) {
        expect(quantizeNoteInScale(0.37, scale, 1)).toBe(quantizeNormToMidi(0.37, scale, 1));
      }
    });

    it('builds ascending unique MIDI notes up to baseMidi + spanOctaves * 12', () => {
      const majorNotes = buildScaleMidiNotes('major', 48, 2);
      expect(majorNotes[0]).toBe(48);
      expect(majorNotes[majorNotes.length - 1]).toBe(72);
      expect(majorNotes.length).toBe(15);
    });
  });

  describe('harmonic finger interval offsets', () => {
    it.each(ALL_SCALES)(
      'keeps finger 2/3/4 offsets inside the %s scale and higher than index finger',
      (scale) => {
        const baseMidi = 48;
        const intervals = SCALE_INTERVALS[scale];
        const noneMidi = quantizeNormToMidi(0.4, scale, 0, baseMidi, 3);
        const indexMidi = quantizeNormToMidi(0.4, scale, 1, baseMidi, 3);
        const middleMidi = quantizeNormToMidi(0.4, scale, 2, baseMidi, 3);
        const ringMidi = quantizeNormToMidi(0.4, scale, 3, baseMidi, 3);
        const pinkyMidi = quantizeNormToMidi(0.4, scale, 4, baseMidi, 3);

        expect(indexMidi).toBe(noneMidi);
        expect(middleMidi).toBeGreaterThan(indexMidi);
        expect(ringMidi).toBeGreaterThan(middleMidi);
        expect(pinkyMidi).toBeGreaterThan(ringMidi);

        for (const midi of [middleMidi, ringMidi, pinkyMidi]) {
          expect(intervals).toContain((midi - baseMidi) % 12);
          expect(midi).toBeLessThanOrEqual(baseMidi + 3 * 12);
        }
      },
    );
  });

  describe('mapPitchToFrequency (quantized and glide modes)', () => {
    it('maps quantized pitch to discrete scale frequencies and note labels', () => {
      const low = mapPitchToFrequency(0, 'major', 'quantized', 1);
      expect(low.noteLabel).toBe('C3');
      expect(low.frequencyHz).toBeCloseTo(midiToHz(48), 5);

      const high = mapPitchToFrequency(1, 'major', 'quantized', 1);
      expect(high.noteLabel).toBe('C6');
      expect(high.frequencyHz).toBeCloseTo(midiToHz(84), 5);
    });

    it('maps glide pitch continuously across the range without quantization steps', () => {
      const a = mapPitchToFrequency(0.5, 'minor-pentatonic', 'glide', 1);
      const b = mapPitchToFrequency(0.51, 'minor-pentatonic', 'glide', 1);
      const c = mapPitchToFrequency(0.52, 'minor-pentatonic', 'glide', 1);

      expect(b.frequencyHz).toBeGreaterThan(a.frequencyHz);
      expect(c.frequencyHz).toBeGreaterThan(b.frequencyHz);

      const finger2 = mapPitchToFrequency(0.4, 'minor-pentatonic', 'glide', 2);
      const finger1 = mapPitchToFrequency(0.4, 'minor-pentatonic', 'glide', 1);
      expect(finger2.frequencyHz).toBeGreaterThan(finger1.frequencyHz);
    });
  });

  describe('mapPaceToBpm', () => {
    it('maps [0..1] linearly to [55..190] BPM and clamps out-of-range inputs', () => {
      expect(mapPaceToBpm(-0.2)).toBe(55);
      expect(mapPaceToBpm(0)).toBe(55);
      expect(mapPaceToBpm(0.5)).toBe(123);
      expect(mapPaceToBpm(1)).toBe(190);
      expect(mapPaceToBpm(1.8)).toBe(190);
    });
  });

  describe('mapToneToCutoffHz', () => {
    it('maps [0..1] logarithmically to [280..9500] Hz and clamps out-of-range inputs', () => {
      expect(mapToneToCutoffHz(-1)).toBeCloseTo(280, 5);
      expect(mapToneToCutoffHz(0)).toBeCloseTo(280, 5);
      expect(mapToneToCutoffHz(1)).toBeCloseTo(9500, 5);
      expect(mapToneToCutoffHz(2)).toBeCloseTo(9500, 5);

      const mid = mapToneToCutoffHz(0.5);
      const geometricMean = Math.sqrt(280 * 9500);
      const arithmeticMean = (280 + 9500) / 2;

      expect(mid).toBeCloseTo(geometricMean, 4);
      expect(mid).toBeLessThan(arithmeticMean);
    });
  });

  describe('selectDrumPiece', () => {
    it('maps vertical height zones for index pinch and finger selections 2/3/4', () => {
      expect(selectDrumPiece(0.1, 1).piece).toBe('kick');
      expect(selectDrumPiece(0.4, 1).piece).toBe('tom');
      expect(selectDrumPiece(0.65, 1).piece).toBe('snare');
      expect(selectDrumPiece(0.9, 1).piece).toBe('hihat');

      expect(selectDrumPiece(0.1, 2).piece).toBe('snare');
      expect(selectDrumPiece(0.1, 3).piece).toBe('tom');
      expect(selectDrumPiece(0.1, 4).piece).toBe('hihat');
    });
  });

  describe('getJazzChordNotes', () => {
    it('returns a 3-note scale voicing and root frequency', () => {
      const chord = getJazzChordNotes(0.3, 'dorian', 48);
      expect(chord.notes.length).toBe(3);
      expect(chord.rootFrequencyHz).toBeGreaterThan(100);
      expect(chord.label).toContain('Jazz');
    });
  });
});
