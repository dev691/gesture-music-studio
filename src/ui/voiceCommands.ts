import type { BackingTrackId } from '../audio/backingTrack';
import type { InstrumentPreset } from '../shared/contracts';

export type VoiceCommandAction =
  | { type: 'set-menu'; open: boolean }
  | { type: 'preset'; preset: InstrumentPreset }
  | { type: 'guide'; enabled: boolean }
  | { type: 'volume-delta'; delta: number }
  | { type: 'music'; trackId: BackingTrackId }
  | { type: 'mirror-toggle' }
  | { type: 'fullscreen-toggle' }
  | { type: 'loop-activate' }
  | { type: 'loop-stop' };

/**
 * Pure transcript parser turning spoken commands into studio actions.
 */
export function parseVoiceCommand(rawTranscript: string): VoiceCommandAction | null {
  let text = rawTranscript
    .toLowerCase()
    .replace(/[.,!?;:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return null;

  // Strip optional wake-word prefixes ("GMS ...", "G M S ...", "Hey GMS ...", "Gesture Music ...")
  text = text
    .replace(/^(?:hey\s+|ok\s+)?(?:g\s*m\s*s|gms|gesture music(?:\s+studio)?)\s+/, '')
    .trim();
  if (!text) return null;

  // Mode switching (Cursor / Menu Mode vs Instrument / Play Mode)
  if (
    text.includes('cursor mode') ||
    text.includes('open cursor') ||
    text.includes('open menu') ||
    text.includes('show menu') ||
    text.includes('menu mode') ||
    text === 'activate' ||
    text.includes('activate cursor')
  ) {
    return { type: 'set-menu', open: true };
  }
  if (
    text.includes('instrument mode') ||
    text.includes('open instrument') ||
    text.includes('play mode') ||
    text.includes('back to instrument') ||
    text.includes('close cursor') ||
    text.includes('close menu') ||
    text.includes('hide menu')
  ) {
    return { type: 'set-menu', open: false };
  }

  // Fullscreen display toggle
  if (text.includes('fullscreen') || text.includes('full screen')) {
    return { type: 'fullscreen-toggle' };
  }

  // Instrument presets (accept "open DJ pad", "open keyboard", "piano", etc.)
  if (text.includes('dj') || text.includes('launchpad') || text.includes('beat pad')) {
    return { type: 'preset', preset: 'dj-pad' };
  }
  if (text.includes('drum jazz') || text.includes('drum and jazz') || text.includes('jazz pad')) {
    return { type: 'preset', preset: 'drum-jazz' };
  }
  if (text.includes('drum kit') || text.includes('drums') || text.includes('drum')) {
    return { type: 'preset', preset: 'drum-kit' };
  }
  if (text.includes('piano') || text.includes('keyboard') || text.includes('keys')) {
    return { type: 'preset', preset: 'electric-piano' };
  }
  if (text.includes('harp')) {
    return { type: 'preset', preset: 'plucked-harp' };
  }
  if (text.includes('bass')) {
    return { type: 'preset', preset: 'bass-lead' };
  }
  if (text.includes('warm pad') || text.includes('synth pad') || text.includes('synth')) {
    return { type: 'preset', preset: 'warm-pad' };
  }

  // Guided learning
  if (
    text.includes('guide on') ||
    text.includes('start guide') ||
    text.includes('enable guide') ||
    text.includes('turn the guide on') ||
    text.includes('turn on guide')
  ) {
    return { type: 'guide', enabled: true };
  }
  if (
    text.includes('guide off') ||
    text.includes('stop guide') ||
    text.includes('disable guide') ||
    text.includes('turn the guide off') ||
    text.includes('turn off guide')
  ) {
    return { type: 'guide', enabled: false };
  }

  // Beat looper
  if (
    text.includes('stop loop') ||
    text.includes('clear loop') ||
    text.includes('stop beat') ||
    text.includes('clear beat')
  ) {
    return { type: 'loop-stop' };
  }
  if (
    text.includes('record beat') ||
    text.includes('start loop') ||
    text.includes('loop beat') ||
    text.includes('keep the beat')
  ) {
    return { type: 'loop-activate' };
  }

  // Volume
  if (text.includes('volume up') || text.includes('louder') || text.includes('increase volume')) {
    return { type: 'volume-delta', delta: 15 };
  }
  if (text.includes('volume down') || text.includes('quieter') || text.includes('decrease volume')) {
    return { type: 'volume-delta', delta: -15 };
  }

  // Backing music
  if (text.includes('music off') || text.includes('stop music')) {
    return { type: 'music', trackId: 'off' };
  }
  if (text.includes('lo-fi') || text.includes('lofi')) {
    return { type: 'music', trackId: 'lofi-chill' };
  }
  if (text.includes('jazz swing') || text.includes('swing')) {
    return { type: 'music', trackId: 'jazz-swing' };
  }
  if (text.includes('synthwave')) {
    return { type: 'music', trackId: 'synthwave' };
  }

  // Camera mirror
  if (text.includes('flip camera') || text.includes('mirror')) {
    return { type: 'mirror-toggle' };
  }

  return null;
}

interface MinimalSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

/**
 * Local Web Speech API voice command controller (zero cloud tokens).
 */
export class VoiceCommandController {
  private recognition: MinimalSpeechRecognition | null = null;
  private active = false;
  private readonly onCommand: (action: VoiceCommandAction, transcript: string) => void;
  private readonly onStateChange?: (active: boolean, supported: boolean) => void;

  constructor(options: {
    onCommand: (action: VoiceCommandAction, transcript: string) => void;
    onStateChange?: (active: boolean, supported: boolean) => void;
  }) {
    this.onCommand = options.onCommand;
    this.onStateChange = options.onStateChange;
  }

  public isSupported(): boolean {
    if (typeof window === 'undefined') return false;
    const win = window as unknown as Record<string, unknown>;
    return Boolean(win.SpeechRecognition || win.webkitSpeechRecognition);
  }

  public isActive(): boolean {
    return this.active;
  }

  public toggle(): boolean {
    if (this.active) {
      this.stop();
    } else {
      this.start();
    }
    return this.active;
  }

  public start(): boolean {
    if (this.active) return true;
    const win = window as unknown as {
      SpeechRecognition?: new () => MinimalSpeechRecognition;
      webkitSpeechRecognition?: new () => MinimalSpeechRecognition;
    };
    const Ctor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (!Ctor) {
      this.onStateChange?.(false, false);
      return false;
    }

    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = false;
    rec.lang = 'en-US';

    rec.onresult = (event) => {
      const idx = event.results.length - 1;
      const transcript = event.results[idx]?.[0]?.transcript ?? '';
      const action = parseVoiceCommand(transcript);
      if (action) {
        this.onCommand(action, transcript);
      }
    };

    rec.onerror = () => {
      // Keep running on transient no-speech errors
    };

    rec.onend = () => {
      if (this.active) {
        try {
          rec.start();
        } catch {
          this.active = false;
          this.onStateChange?.(false, true);
        }
      }
    };

    try {
      rec.start();
      this.recognition = rec;
      this.active = true;
      this.onStateChange?.(true, true);
      return true;
    } catch {
      this.active = false;
      this.onStateChange?.(false, true);
      return false;
    }
  }

  public stop(): void {
    this.active = false;
    try {
      this.recognition?.stop();
    } catch {
      // Ignore stop errors
    }
    this.recognition = null;
    this.onStateChange?.(false, this.isSupported());
  }
}
