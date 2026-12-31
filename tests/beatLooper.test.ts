import { describe, expect, it } from 'vitest';
import { BeatLooper } from '../src/audio/beatLooper';

describe('BeatLooper', () => {
  it('activates on single click, records beats, plays continuously, and stops on double-click clear', () => {
    const looper = new BeatLooper({ defaultLoopMs: 1200 });

    expect(looper.getState(0).mode).toBe('idle');

    // 1st click arms recording
    expect(looper.activate(1000).mode).toBe('armed');

    // Playing hits records them into the beat bar
    looper.recordTriggers([{ kind: 'dj', sampleId: '808-kick', pitchHz: 46, label: '808 Kick' }], 1100);
    expect(looper.getState(1100).mode).toBe('recording');

    looper.recordTriggers([{ kind: 'dj', sampleId: 'trap-snare', pitchHz: 220, label: 'Trap Snare' }], 1700);
    expect(looper.getState(1700).eventCount).toBe(2);

    // Passing 1200ms auto-transitions into continuous loop playback
    looper.tick(2350);
    expect(looper.getState(2350).mode).toBe('playing');

    // Advances across recorded offsets (0ms -> 600ms) and replays both hits continuously
    const firstHits = looper.tick(2351);
    expect(firstHits.map((t) => t.label)).toContain('808 Kick');

    const secondHits = looper.tick(2990);
    expect(secondHits.map((t) => t.label)).toContain('Trap Snare');

    // Double-click stop clears immediately
    const cleared = looper.stopAndClear(3100);
    expect(cleared.mode).toBe('idle');
    expect(cleared.eventCount).toBe(0);
  });
});
