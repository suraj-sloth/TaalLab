// Acid Box: settings, presets and note parsing for the Rust TB-303-style voice
// (engine/src/acid.rs, played through worklets/acid.worklet.ts).
//
// In live code an acid note can carry two marks:
//   c2^   accent: louder, with an extra filter "wow"
//   c2-   slide: hold into the next note and glide to its pitch (no new attack)
//   c2^-  both

import { noteToMidi } from './engine';

export interface AcidParams {
  /** Filter cutoff in Hz, before the envelope opens it. */
  cutoff: number;
  /** 0..1: feedback; near 1 the filter whistles. */
  resonance: number;
  /** 0..1: how far each note opens the filter. */
  envMod: number;
  /** Seconds for the filter envelope to close. */
  decay: number;
  /** 0..1: how much accented notes jump out. */
  accent: number;
  square: boolean;
  /** 0..1: distortion pedal after the voice. */
  dist: number;
}

export interface AcidPreset {
  id: string;
  name: string;
  description: string;
  params: AcidParams;
}

export const ACID_PRESETS: AcidPreset[] = [
  {
    id: 'classic',
    name: 'Classic',
    description: 'Middle of every knob: rubbery, squelchy, the sound of 1987 Chicago acid house.',
    params: { cutoff: 350, resonance: 0.72, envMod: 0.55, decay: 0.45, accent: 0.7, square: false, dist: 0 },
  },
  {
    id: 'squelch',
    name: 'Squelch',
    description: 'Resonance near the top and a strong envelope: every note says "yow". Ride the cutoff knob while it plays.',
    params: { cutoff: 250, resonance: 0.9, envMod: 0.75, decay: 0.35, accent: 0.85, square: false, dist: 0.15 },
  },
  {
    id: 'rubber',
    name: 'Dark rubber',
    description: 'Filter mostly closed, square wave, little resonance: a deep, bouncy bass that hides under a techno groove.',
    params: { cutoff: 180, resonance: 0.45, envMod: 0.35, decay: 0.25, accent: 0.5, square: true, dist: 0 },
  },
  {
    id: 'screamer',
    name: 'Screamer',
    description: 'Open filter, high resonance and heavy distortion: the hard, screaming acid of 90s acid techno.',
    params: { cutoff: 900, resonance: 0.85, envMod: 0.6, decay: 0.6, accent: 0.9, square: false, dist: 0.7 },
  },
];

export const DEFAULT_ACID: AcidParams = { ...ACID_PRESETS[0].params };

/** A note on the acid track. "x" = A1. */
export interface AcidNote {
  midi: number;
  accent: boolean;
  slide: boolean;
}

const DEFAULT_ACID_MIDI = 33;

/** "c2^-" → C2, accented, sliding. Returns null if it isn't a note. */
export function parseAcidWord(word: string): AcidNote | null {
  const m = /^([a-z0-9#]+?)([\^-]*)$/.exec(word.toLowerCase());
  if (!m) return null;
  const midi = m[1] === 'x' ? DEFAULT_ACID_MIDI : noteToMidi(m[1]);
  if (midi === null) return null;
  return { midi, accent: m[2].includes('^'), slide: m[2].includes('-') };
}

/** The word for a note: base name plus ^ (accent) and - (slide). */
export function acidWord(base: string, accent: boolean, slide: boolean): string {
  return `${base}${accent ? '^' : ''}${slide ? '-' : ''}`;
}

/** Split a word into its note name and marks. */
export function splitAcidWord(word: string): { base: string; accent: boolean; slide: boolean } {
  const m = /^(.*?)([\^-]*)$/.exec(word)!;
  return { base: m[1], accent: m[2].includes('^'), slide: m[2].includes('-') };
}

/** Fraction of a step the gate stays down on a normal (non-slide) note. A 303 holds about half. */
export const ACID_GATE = 0.55;
