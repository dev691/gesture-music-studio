import {
  buildScaleMidiNotes,
  getJazzChordNotes,
  midiToHz,
  midiToNoteName,
} from '../audio/scales';
import type {
  GestureFrame,
  InstrumentPreset,
  PhysicalTriggerSpec,
  Point3D,
  ScaleName,
} from '../shared/contracts';
import type { GuidedHudState } from './guidedCoach';
import type { HandZoneTrackerState, VrZoneRect } from './vrInstruments';

export interface PhysicalElementDef {
  id: string;
  label: string;
  sublabel: string;
  visualClass: string;
  isSharp?: boolean;
  trigger: PhysicalTriggerSpec;
}

export interface PhysicalStrikeEvent {
  id: string;
  trigger: PhysicalTriggerSpec;
}

export interface PhysicalStageResult {
  hoveredIds: string[];
  strikes: PhysicalStrikeEvent[];
}

const STRIKE_COOLDOWN_MS = 140;
const DOWNWARD_STRIKE_PX = 12;
const DOUBLE_TAP_STOP_WINDOW_MS = 850;
const POST_STOP_SUPPRESS_MS = 850;

/**
 * Generates the exact physical instrument elements (keys, strings, drumheads,
 * cymbals, or chord pads) for the active InstrumentPreset and ScaleName.
 */
export function buildPhysicalElements(
  preset: InstrumentPreset,
  scale: ScaleName,
): PhysicalElementDef[] {
  const scaleMidis = buildScaleMidiNotes(scale, 60, 2);
  const eightNotes = scaleMidis.slice(0, 8);

  switch (preset) {
    case 'dj-pad':
      return [
        {
          id: 'dj-loop-house',
          label: 'House Loop',
          sublabel: 'Deck A • 4/4',
          visualClass: 'phys-dj-pad phys-dj-loop',
          trigger: { kind: 'dj', sampleId: 'loop-house', pitchHz: 120, label: 'HOUSE LOOP' },
        },
        {
          id: 'dj-loop-trap',
          label: 'Trap Loop',
          sublabel: 'Deck B • 808',
          visualClass: 'phys-dj-pad phys-dj-loop',
          trigger: { kind: 'dj', sampleId: 'loop-trap', pitchHz: 140, label: 'TRAP LOOP' },
        },
        {
          id: 'dj-laser',
          label: 'Laser FX',
          sublabel: 'FX Sweep',
          visualClass: 'phys-dj-pad phys-dj-fx',
          trigger: { kind: 'dj', sampleId: 'laser-fx', pitchHz: 880, label: 'LASER FX' },
        },
        {
          id: 'dj-impact',
          label: 'Drop Impact',
          sublabel: 'Sub + Crash',
          visualClass: 'phys-dj-pad phys-dj-fx',
          trigger: { kind: 'dj', sampleId: 'drop-impact', pitchHz: 56, label: 'DROP!' },
        },
        {
          id: 'dj-stab',
          label: 'EDM Stab',
          sublabel: 'Chord Hit',
          visualClass: 'phys-dj-pad phys-dj-synth',
          trigger: { kind: 'dj', sampleId: 'edm-stab', pitchHz: 262, label: 'EDM STAB' },
        },
        {
          id: 'dj-acid',
          label: 'Acid Bass',
          sublabel: '303 Drop',
          visualClass: 'phys-dj-pad phys-dj-synth',
          trigger: { kind: 'dj', sampleId: 'acid-bass', pitchHz: 65, label: 'ACID BASS' },
        },
        {
          id: 'dj-lead',
          label: 'Synth Lead',
          sublabel: 'Festival',
          visualClass: 'phys-dj-pad phys-dj-synth',
          trigger: { kind: 'dj', sampleId: 'festival-lead', pitchHz: 392, label: 'LEAD' },
        },
        {
          id: 'dj-bell',
          label: 'Bell Chop',
          sublabel: 'FM Pluck',
          visualClass: 'phys-dj-pad phys-dj-synth',
          trigger: { kind: 'dj', sampleId: 'bell-chop', pitchHz: 587, label: 'BELL CHOP' },
        },
        {
          id: 'dj-808',
          label: '808 Kick',
          sublabel: 'Sub Boom',
          visualClass: 'phys-dj-pad phys-dj-beat',
          trigger: { kind: 'dj', sampleId: '808-kick', pitchHz: 46, label: '808 KICK' },
        },
        {
          id: 'dj-snare',
          label: 'Trap Snare',
          sublabel: 'Club Snap',
          visualClass: 'phys-dj-pad phys-dj-beat',
          trigger: { kind: 'dj', sampleId: 'trap-snare', pitchHz: 220, label: 'SNARE' },
        },
        {
          id: 'dj-clap',
          label: 'Club Clap',
          sublabel: 'Stereo Hit',
          visualClass: 'phys-dj-pad phys-dj-beat',
          trigger: { kind: 'dj', sampleId: 'club-clap', pitchHz: 260, label: 'CLAP' },
        },
        {
          id: 'dj-hat-roll',
          label: 'Hi-Hat Roll',
          sublabel: '32nd Burst',
          visualClass: 'phys-dj-pad phys-dj-beat',
          trigger: { kind: 'dj', sampleId: 'hat-roll', pitchHz: 520, label: 'HAT ROLL' },
        },
      ];

    case 'drum-jazz': {
      const jazzChords = [0, 0.3, 0.6, 0.9].map((norm) =>
        getJazzChordNotes(norm, scale, 52),
      );
      return [
        {
          id: 'dj-hihat',
          label: 'Hi-Hat',
          sublabel: 'Cymbal',
          visualClass: 'phys-drum phys-cymbal phys-hihat',
          trigger: { kind: 'drum', piece: 'hihat', pitchHz: 420, label: 'HI-HAT' },
        },
        {
          id: 'dj-snare',
          label: 'Snare',
          sublabel: 'Snap',
          visualClass: 'phys-drum phys-snare',
          trigger: { kind: 'drum', piece: 'snare', pitchHz: 210, label: 'SNARE' },
        },
        {
          id: 'dj-tom',
          label: 'Tom',
          sublabel: 'Perc',
          visualClass: 'phys-drum phys-tom',
          trigger: { kind: 'drum', piece: 'tom', pitchHz: 130, label: 'TOM' },
        },
        {
          id: 'dj-kick',
          label: 'Kick',
          sublabel: 'Bass Drum',
          visualClass: 'phys-drum phys-kick',
          trigger: { kind: 'drum', piece: 'kick', pitchHz: 56, label: 'KICK' },
        },
        ...jazzChords.map((chord, idx) => ({
          id: `dj-jazz-${idx}`,
          label: chord.notes[0] ?? 'C4',
          sublabel: 'Jazz 7th',
          visualClass: 'phys-key phys-key-jazz',
          trigger: {
            kind: 'note' as const,
            preset: 'electric-piano' as const,
            notes: chord.notes,
            frequencyHz: chord.rootFrequencyHz,
            label: chord.label,
          },
        })),
      ];
    }

    case 'drum-kit':
      return [
        {
          id: 'dk-crash',
          label: 'Crash',
          sublabel: 'Bright Cymbal',
          visualClass: 'phys-drum phys-cymbal phys-crash',
          trigger: { kind: 'drum', piece: 'crash', pitchHz: 540, label: 'CRASH' },
        },
        {
          id: 'dk-hihat',
          label: 'Hi-Hat',
          sublabel: 'Closed / Tight',
          visualClass: 'phys-drum phys-cymbal phys-hihat',
          trigger: { kind: 'drum', piece: 'hihat', pitchHz: 400, label: 'HI-HAT' },
        },
        {
          id: 'dk-ride',
          label: 'Ride',
          sublabel: 'Bell Shimmer',
          visualClass: 'phys-drum phys-cymbal phys-ride',
          trigger: { kind: 'drum', piece: 'ride', pitchHz: 340, label: 'RIDE' },
        },
        {
          id: 'dk-snare',
          label: 'Snare',
          sublabel: 'Center Head',
          visualClass: 'phys-drum phys-snare',
          trigger: { kind: 'drum', piece: 'snare', pitchHz: 215, label: 'SNARE' },
        },
        {
          id: 'dk-tom',
          label: 'Rack Tom',
          sublabel: 'Mid Drum',
          visualClass: 'phys-drum phys-tom',
          trigger: { kind: 'drum', piece: 'tom', pitchHz: 132, label: 'TOM' },
        },
        {
          id: 'dk-kick',
          label: 'Kick Bass',
          sublabel: 'Sub Punch',
          visualClass: 'phys-drum phys-kick',
          trigger: { kind: 'drum', piece: 'kick', pitchHz: 55, label: 'KICK' },
        },
      ];

    case 'electric-piano':
      return eightNotes.map((midi, idx) => {
        const name = midiToNoteName(midi);
        const isSharp = name.includes('#');
        return {
          id: `piano-${idx}`,
          label: name,
          sublabel: isSharp ? 'Sharp' : 'Key',
          visualClass: isSharp ? 'phys-piano-key is-sharp' : 'phys-piano-key',
          isSharp,
          trigger: {
            kind: 'note',
            preset: 'electric-piano',
            notes: [name],
            frequencyHz: midiToHz(midi),
            label: name,
          },
        };
      });

    case 'plucked-harp':
      return eightNotes.map((midi, idx) => {
        const name = midiToNoteName(midi);
        return {
          id: `harp-${idx}`,
          label: name,
          sublabel: `Str ${idx + 1}`,
          visualClass: 'phys-harp-string',
          trigger: {
            kind: 'note',
            preset: 'plucked-harp',
            notes: [name],
            frequencyHz: midiToHz(midi),
            label: name,
          },
        };
      });

    case 'bass-lead': {
      const bassMidis = buildScaleMidiNotes(scale, 36, 2).slice(0, 6);
      return bassMidis.map((midi, idx) => {
        const name = midiToNoteName(midi);
        return {
          id: `bass-${idx}`,
          label: name,
          sublabel: `Fret ${idx + 1}`,
          visualClass: 'phys-bass-fret',
          trigger: {
            kind: 'note',
            preset: 'bass-lead',
            notes: [name],
            frequencyHz: midiToHz(midi),
            label: `Bass ${name}`,
          },
        };
      });
    }

    case 'warm-pad': {
      const norms = [0, 0.2, 0.4, 0.6, 0.8, 1];
      return norms.map((norm, idx) => {
        const chord = getJazzChordNotes(norm, scale, 48);
        return {
          id: `pad-${idx}`,
          label: `${chord.notes[0]} Chord`,
          sublabel: chord.notes.join('·'),
          visualClass: 'phys-chord-pad',
          trigger: {
            kind: 'note',
            preset: 'warm-pad',
            notes: chord.notes,
            frequencyHz: chord.rootFrequencyHz,
            label: `${chord.notes[0]} Pad`,
          },
        };
      });
    }
  }
}

interface PhysicalHandState {
  lastElementId: string | null;
  enteredAtMs: number;
  latchedThisHover: boolean;
  lastClientY: number;
  lastPinch: boolean;
  lastStrikeById: Record<string, number>;
}

/**
 * Renders and tracks physical on-screen instruments (Drum Kit, Piano Keys,
 * Harp Strings, Bass Fretboard, Warm Pads, or Dual Drum + Jazz) so users
 * can see and strike exact keys/strings/drums with their hands or pointer.
 */
export class PhysicalInstrumentStage {
  private readonly stageElement: HTMLElement;
  private readonly videoElement: HTMLVideoElement;
  private readonly containerEl: HTMLElement;
  private readonly onManualTap?: (trigger: PhysicalTriggerSpec) => void;
  private readonly onDoubleTap?: (trigger: PhysicalTriggerSpec, elementId: string) => void;
  private readonly onHoldLatch?: (trigger: PhysicalTriggerSpec, elementId: string) => void;

  private preset: InstrumentPreset;
  private scale: ScaleName;
  private mirrored: boolean;
  private elements: PhysicalElementDef[] = [];
  private domNodes = new Map<string, HTMLElement>();
  private handStates = new Map<string, PhysicalHandState>();
  private activeDjLoop: 'off' | 'house' | 'trap' = 'off';
  private latchedIds = new Set<string>();
  private lastStrikeWindowById = new Map<string, number>();
  private suppressUntilById = new Map<string, number>();

  constructor(options: {
    stageElement: HTMLElement;
    videoElement: HTMLVideoElement;
    containerEl: HTMLElement;
    preset: InstrumentPreset;
    scale: ScaleName;
    mirrored?: boolean;
    onManualTap?: (trigger: PhysicalTriggerSpec) => void;
    onDoubleTap?: (trigger: PhysicalTriggerSpec, elementId: string) => void;
    onHoldLatch?: (trigger: PhysicalTriggerSpec, elementId: string) => void;
  }) {
    this.stageElement = options.stageElement;
    this.videoElement = options.videoElement;
    this.containerEl = options.containerEl;
    this.preset = options.preset;
    this.scale = options.scale;
    this.mirrored = options.mirrored ?? true;
    this.onManualTap = options.onManualTap;
    this.onDoubleTap = options.onDoubleTap;
    this.onHoldLatch = options.onHoldLatch;

    this.renderInstrument();
  }

  public setMirrored(mirrored: boolean): void {
    this.mirrored = mirrored;
  }

  public setInstrument(preset: InstrumentPreset, scale: ScaleName): void {
    if (this.preset === preset && this.scale === scale) return;
    this.preset = preset;
    this.scale = scale;
    this.handStates.clear();
    this.renderInstrument();
  }

  public getElements(): readonly PhysicalElementDef[] {
    return this.elements;
  }

  public syncDjLoopState(activeLoop: 'off' | 'house' | 'trap'): void {
    this.activeDjLoop = activeLoop;
    this.domNodes.get('dj-loop-house')?.classList.toggle('is-loop-active', activeLoop === 'house');
    this.domNodes.get('dj-loop-trap')?.classList.toggle('is-loop-active', activeLoop === 'trap');
  }

  public syncLatchedElements(latchedIds: ReadonlySet<string>): void {
    this.latchedIds = new Set(latchedIds);
    for (const [id, el] of this.domNodes.entries()) {
      const latched = latchedIds.has(id);
      el.classList.toggle('is-pad-latched', latched);
    }
  }

  private isElementLooping(id: string): boolean {
    if (id === 'dj-loop-house' && this.activeDjLoop === 'house') return true;
    if (id === 'dj-loop-trap' && this.activeDjLoop === 'trap') return true;
    return this.latchedIds.has(id);
  }

  /**
   * Handles single-tap recording vs double-tap deactivation on any active loop pad
   * (shared across air-gesture strikes and pointerdown/touch taps).
   */
  private handleTapDeactivationGuard(
    trigger: PhysicalTriggerSpec,
    id: string,
    nowMs: number
  ): 'suppressed' | 'deactivated' | 'allow' {
    if (nowMs < (this.suppressUntilById.get(id) ?? 0)) {
      return 'suppressed';
    }

    const prevTapMs = this.lastStrikeWindowById.get(id) ?? -Infinity;
    if (this.isElementLooping(id) && nowMs - prevTapMs <= DOUBLE_TAP_STOP_WINDOW_MS) {
      this.lastStrikeWindowById.delete(id);
      this.suppressUntilById.set(id, nowMs + POST_STOP_SUPPRESS_MS);
      this.onDoubleTap?.(trigger, id);
      return 'deactivated';
    }

    this.lastStrikeWindowById.set(id, nowMs);
    return 'allow';
  }

  public applyGuidedState(guide: GuidedHudState): void {
    for (const [id, el] of this.domNodes.entries()) {
      const isTarget = guide.enabled && guide.targetElementId === id;
      const isNext = guide.enabled && !isTarget && guide.nextElementId === id;

      el.classList.toggle('is-guide-target', isTarget);
      el.classList.toggle('is-guide-hit-window', isTarget && guide.isHitWindow);
      el.classList.toggle('is-guide-next', isNext);

      let badge = el.querySelector<HTMLSpanElement>('.phys-guide-badge');
      if (isTarget) {
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'phys-guide-badge';
          el.appendChild(badge);
        }
        badge.textContent =
          guide.countdownSeconds <= 0.2 ? 'NOW!' : `${guide.countdownSeconds.toFixed(1)}s`;
      } else if (isNext) {
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'phys-guide-badge is-next';
          el.appendChild(badge);
        }
        badge.classList.add('is-next');
        badge.textContent = 'NEXT';
      } else if (badge) {
        badge.remove();
      }
    }
  }

  public reset(): void {
    this.handStates.clear();
    for (const el of this.domNodes.values()) {
      el.classList.remove('is-vr-hover', 'is-vr-struck');
    }
  }

  public update(frame: GestureFrame | null, nowMs = performance.now()): PhysicalStageResult {
    if (!frame || !frame.isPresent) {
      this.handStates.clear();
      this.clearHover();
      return { hoveredIds: [], strikes: [] };
    }

    const stageRect = this.stageElement.getBoundingClientRect();
    if (stageRect.width <= 0 || stageRect.height <= 0) {
      return { hoveredIds: [], strikes: [] };
    }

    const measured = this.measureElements();
    const hands = [frame, ...(frame.secondaryHands ?? [])].filter(
      (h) => h.isPresent && h.landmarks.length >= 21,
    );

    const FINGERTIPS = [4, 8, 12, 16, 20] as const;
    const hoveredSet = new Set<string>();
    const struckThisFrame = new Set<string>();
    const strikes: PhysicalStrikeEvent[] = [];
    const activeFingerKeys = new Set<string>();

    hands.forEach((hand, idx) => {
      const handBaseKey = hand.handedness !== 'Unknown' ? hand.handedness : `hand-${idx}`;

      for (const tipIdx of FINGERTIPS) {
        const tip = hand.landmarks[tipIdx];
        if (!tip) continue;

        const key = `${handBaseKey}-tip-${tipIdx}`;
        activeFingerKeys.add(key);

        const local = this.projectToStage(tip, stageRect.width, stageRect.height);
        const clientX = stageRect.left + local.x;
        const clientY = stageRect.top + local.y;

        let hitEl: { def: PhysicalElementDef; rect: DOMRect } | null = null;
        for (const item of measured) {
          if (
            clientX >= item.rect.left &&
            clientX <= item.rect.right &&
            clientY >= item.rect.top &&
            clientY <= item.rect.bottom
          ) {
            hitEl = item;
            break;
          }
        }

        const prev: PhysicalHandState = this.handStates.get(key) ?? {
          lastElementId: null,
          enteredAtMs: nowMs,
          latchedThisHover: false,
          lastClientY: clientY,
          lastPinch: false,
          lastStrikeById: {},
        };

        const hoveredId = hitEl ? hitEl.def.id : null;
        const enteredNew = hoveredId !== null && hoveredId !== prev.lastElementId;
        const downwardStrike = clientY - prev.lastClientY >= DOWNWARD_STRIKE_PX;
        const enteredAtMs = enteredNew ? nowMs : hoveredId ? prev.enteredAtMs : nowMs;
        let latchedThisHover = enteredNew || !hoveredId ? false : prev.latchedThisHover;

        if (hitEl && hoveredId) {
          hoveredSet.add(hoveredId);
          const lastHitMs = prev.lastStrikeById[hoveredId] ?? -Infinity;
          if (
            nowMs - lastHitMs >= STRIKE_COOLDOWN_MS &&
            (enteredNew || downwardStrike)
          ) {
            prev.lastStrikeById[hoveredId] = nowMs;
            const guard = this.handleTapDeactivationGuard(hitEl.def.trigger, hoveredId, nowMs);
            if (guard === 'deactivated') {
              latchedThisHover = true;
            } else if (guard === 'allow' && !struckThisFrame.has(hoveredId)) {
              struckThisFrame.add(hoveredId);
              strikes.push({ id: hoveredId, trigger: hitEl.def.trigger });
              this.flashElement(hoveredId);
            }
          }

          if (
            !latchedThisHover &&
            nowMs >= (this.suppressUntilById.get(hoveredId) ?? 0) &&
            nowMs - enteredAtMs >= 1000
          ) {
            latchedThisHover = true;
            this.onHoldLatch?.(hitEl.def.trigger, hoveredId);
          }
        }

        this.handStates.set(key, {
          lastElementId: hoveredId,
          enteredAtMs,
          latchedThisHover,
          lastClientY: clientY,
          lastPinch: false,
          lastStrikeById: prev.lastStrikeById,
        });
      }
    });

    for (const key of this.handStates.keys()) {
      if (!activeFingerKeys.has(key)) {
        this.handStates.delete(key);
      }
    }

    for (const [id, el] of this.domNodes.entries()) {
      el.classList.toggle('is-vr-hover', hoveredSet.has(id));
    }

    return {
      hoveredIds: Array.from(hoveredSet),
      strikes,
    };
  }

  private renderInstrument(): void {
    this.elements = buildPhysicalElements(this.preset, this.scale);
    this.domNodes.clear();
    this.containerEl.innerHTML = '';
    this.containerEl.dataset.instrument = this.preset;

    if (this.preset === 'drum-jazz') {
      const leftCol = document.createElement('div');
      leftCol.className = 'phys-col phys-col-drums';
      const rightCol = document.createElement('div');
      rightCol.className = 'phys-col phys-col-keys';

      this.elements.forEach((def, idx) => {
        const btn = this.createElementButton(def);
        if (idx < 4) leftCol.appendChild(btn);
        else rightCol.appendChild(btn);
      });

      this.containerEl.append(leftCol, rightCol);
      return;
    }

    const rack = document.createElement('div');
    rack.className = `phys-rack phys-rack-${this.preset}`;
    for (const def of this.elements) {
      rack.appendChild(this.createElementButton(def));
    }
    this.containerEl.appendChild(rack);
  }

  private createElementButton(def: PhysicalElementDef): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `phys-pad ${def.visualClass}`;
    btn.dataset.physId = def.id;

    const sub = document.createElement('span');
    sub.className = 'phys-pad-sub';
    sub.textContent = def.sublabel;

    const label = document.createElement('strong');
    label.className = 'phys-pad-label';
    label.textContent = def.label;

    let holdTimer: number | null = null;
    const cancelHold = () => {
      if (holdTimer !== null) {
        window.clearTimeout(holdTimer);
        holdTimer = null;
      }
    };

    btn.append(sub, label);
    btn.addEventListener('pointerdown', (event) => {
      event.stopPropagation();
      cancelHold();
      const nowMs = performance.now();
      const guard = this.handleTapDeactivationGuard(def.trigger, def.id, nowMs);
      if (guard === 'deactivated' || guard === 'suppressed') {
        return;
      }
      this.flashElement(def.id);
      this.onManualTap?.(def.trigger);
      holdTimer = window.setTimeout(() => {
        holdTimer = null;
        if (performance.now() >= (this.suppressUntilById.get(def.id) ?? 0)) {
          this.onHoldLatch?.(def.trigger, def.id);
        }
      }, 950);
    });
    btn.addEventListener('pointerup', cancelHold);
    btn.addEventListener('pointerleave', cancelHold);
    btn.addEventListener('pointercancel', cancelHold);
    btn.addEventListener('dblclick', (event) => {
      event.stopPropagation();
      cancelHold();
      const nowMs = performance.now();
      this.lastStrikeWindowById.delete(def.id);
      this.suppressUntilById.set(def.id, nowMs + POST_STOP_SUPPRESS_MS);
      this.onDoubleTap?.(def.trigger, def.id);
    });

    this.domNodes.set(def.id, btn);
    return btn;
  }

  private flashElement(id: string): void {
    const el = this.domNodes.get(id);
    if (!el) return;
    el.classList.remove('is-vr-struck');
    void el.offsetWidth;
    el.classList.add('is-vr-struck');
    window.setTimeout(() => {
      el.classList.remove('is-vr-struck');
    }, 220);
  }

  private clearHover(): void {
    for (const el of this.domNodes.values()) {
      el.classList.remove('is-vr-hover');
    }
  }

  private measureElements(): Array<{ def: PhysicalElementDef; rect: DOMRect }> {
    const list: Array<{ def: PhysicalElementDef; rect: DOMRect }> = [];
    for (const def of this.elements) {
      const el = this.domNodes.get(def.id);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        list.push({ def, rect });
      }
    }
    return list;
  }

  private projectToStage(
    point: Point3D,
    stageWidth: number,
    stageHeight: number,
  ): { x: number; y: number } {
    const vw = this.videoElement.videoWidth;
    const vh = this.videoElement.videoHeight;

    let offsetX = 0;
    let offsetY = 0;
    let drawWidth = stageWidth;
    let drawHeight = stageHeight;

    if (vw > 0 && vh > 0) {
      const scale = Math.max(stageWidth / vw, stageHeight / vh);
      drawWidth = vw * scale;
      drawHeight = vh * scale;
      offsetX = (stageWidth - drawWidth) / 2;
      offsetY = (stageHeight - drawHeight) / 2;
    }

    const nx = this.mirrored ? 1 - point.x : point.x;
    return {
      x: offsetX + nx * drawWidth,
      y: offsetY + point.y * drawHeight,
    };
  }
}

export type { HandZoneTrackerState, VrZoneRect };
