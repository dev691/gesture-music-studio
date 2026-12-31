import { describe, expect, it } from 'vitest';
import { parseVoiceCommand } from '../src/ui/voiceCommands';

describe('parseVoiceCommand', () => {
  it('switches cleanly between cursor mode and instrument mode', () => {
    expect(parseVoiceCommand('switch to cursor mode')).toEqual({
      type: 'set-menu',
      open: true,
    });
    expect(parseVoiceCommand('switch back to instrument mode')).toEqual({
      type: 'set-menu',
      open: false,
    });
    expect(parseVoiceCommand('GMS open cursor')).toEqual({
      type: 'set-menu',
      open: true,
    });
    expect(parseVoiceCommand('G M S instrument mode')).toEqual({
      type: 'set-menu',
      open: false,
    });
    expect(parseVoiceCommand('GMS activate')).toEqual({
      type: 'set-menu',
      open: true,
    });
    expect(parseVoiceCommand('G.M.S., open menu!')).toEqual({
      type: 'set-menu',
      open: true,
    });
    expect(parseVoiceCommand('GMS open instrument')).toEqual({
      type: 'set-menu',
      open: false,
    });
  });

  it('parses instrument, music, guide, volume, fullscreen, and mirror voice commands', () => {
    expect(parseVoiceCommand('GMS open DJ pad')).toEqual({
      type: 'preset',
      preset: 'dj-pad',
    });
    expect(parseVoiceCommand('GMS open keyboard')).toEqual({
      type: 'preset',
      preset: 'electric-piano',
    });
    expect(parseVoiceCommand('GMS full screen')).toEqual({
      type: 'fullscreen-toggle',
    });
    expect(parseVoiceCommand('Turn the guide on')).toEqual({
      type: 'guide',
      enabled: true,
    });
    expect(parseVoiceCommand('GMS record beat')).toEqual({
      type: 'loop-activate',
    });
    expect(parseVoiceCommand('GMS stop loop')).toEqual({
      type: 'loop-stop',
    });
    expect(parseVoiceCommand('guide on')).toEqual({
      type: 'guide',
      enabled: true,
    });
    expect(parseVoiceCommand('volume up')).toEqual({
      type: 'volume-delta',
      delta: 15,
    });
    expect(parseVoiceCommand('play lofi')).toEqual({
      type: 'music',
      trackId: 'lofi-chill',
    });
    expect(parseVoiceCommand('flip camera')).toEqual({
      type: 'mirror-toggle',
    });
  });
});
