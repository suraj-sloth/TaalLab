// Synth Anatomy: a classic "subtractive" bass synth.
//
//   oscillator (+ sub) ──► low-pass filter ──► amp ──► bass track
//        tone              removes brightness   volume over time
//
// Start with a bright, buzzy wave and carve it with a filter. Envelopes move
// the filter and the volume over the length of each note. All of it is built
// from the browser's native parts (OscillatorNode, BiquadFilterNode, GainNode),
// so there's no custom DSP here, only settings and automation.

export type Wave = 'sawtooth' | 'square' | 'triangle' | 'sine';

export interface SynthPatch {
  /** Oscillator wave shape. */
  wave: Wave;
  /** Level of a sine one octave below (0..1): weight without extra brightness. */
  sub: number;
  /** Filter cutoff in Hz: frequencies above it are cut. */
  cutoff: number;
  /** Filter resonance 0..1: a boost right at the cutoff (the "squelch"). */
  resonance: number;
  /** How far each note opens the filter above the cutoff, 0..1 (0 to 5 octaves). */
  envAmount: number;
  /** How fast the filter closes back down to the cutoff, in seconds. */
  envDecay: number;
  /** Amp envelope (ADSR), in seconds except sustain (0..1). */
  attack: number;
  decay: number;
  sustain: number;
  release: number;
  /** Note length as a fraction of its step: short = staccato, 1 = legato. */
  gate: number;
  /**
   * Optional: two copies of the oscillator, one tuned up and one down by this
   * many cents (1/100 of a semitone). They drift in and out of phase, which
   * makes the sound wide and "chorused": the classic pad and supersaw trick.
   */
  detune?: number;
}

/** Highest the filter envelope can open: 5 octaves = 32x the cutoff. */
export const ENV_OCTAVES = 5;
/** Peak volume of one voice (the track fader comes after this). */
export const VOICE_LEVEL = 0.45;

/** Resonance 0..1 → the BiquadFilter's Q in dB (the height of the peak at the cutoff). */
export function resonanceToQ(resonance: number): number {
  return resonance * 20;
}

/** Where the filter starts each note: the cutoff, opened by the envelope amount. */
export function filterPeak(p: SynthPatch): number {
  return Math.min(18000, p.cutoff * 2 ** (p.envAmount * ENV_OCTAVES));
}

/** setTargetAtTime gets ~95% of the way in 3 time constants, so "decay = d seconds" uses d/3. */
export const TAU = 1 / 3;

/**
 * The amp envelope's level (0..1) at `t` seconds after the note starts, while
 * the key is held. Used to draw the envelope and to start the release from
 * exactly the right level (no click).
 */
export function envelopeHeld(t: number, p: SynthPatch): number {
  if (t <= 0) return 0;
  if (t < p.attack) return t / p.attack;
  return p.sustain + (1 - p.sustain) * Math.exp(-(t - p.attack) / (p.decay * TAU));
}

/** Level after the key is released at `gateTime`, `t` seconds after the note started. */
export function envelopeAt(t: number, gateTime: number, p: SynthPatch): number {
  if (t <= gateTime) return envelopeHeld(t, p);
  return envelopeHeld(gateTime, p) * Math.exp(-(t - gateTime) / (p.release * RELEASE_TAU));
}

/** Release uses a shorter time constant so the note is really silent (~0.25%) by `release` seconds. */
export const RELEASE_TAU = 1 / 6;

export interface SoundPreset {
  id: string;
  name: string;
  description: string;
  patch: SynthPatch;
}

export const SOUND_PRESETS: SoundPreset[] = [
  {
    id: 'pluck',
    name: 'Pluck',
    description:
      'A sawtooth with the filter snapping shut after each hit: bright "pew" at the start, warm body after. The classic house bass and the sound you heard before M3.',
    patch: { wave: 'sawtooth', sub: 0, cutoff: 250, resonance: 0.25, envAmount: 0.57, envDecay: 0.15, attack: 0.003, decay: 0.3, sustain: 1, release: 0.05, gate: 0.9 },
  },
  {
    id: 'sub',
    name: 'Sub',
    description:
      'A pure sine: no harmonics, so nothing for the filter to remove. Felt more than heard, and laptop speakers barely play it. Use headphones.',
    patch: { wave: 'sine', sub: 0, cutoff: 2000, resonance: 0, envAmount: 0, envDecay: 0.2, attack: 0.005, decay: 0.5, sustain: 1, release: 0.08, gate: 0.95 },
  },
  {
    id: 'deep',
    name: 'Deep house',
    description: 'A round triangle wave with a sub underneath, a gently opening filter and a soft tail. Warm, not buzzy.',
    patch: { wave: 'triangle', sub: 0.5, cutoff: 600, resonance: 0.1, envAmount: 0.3, envDecay: 0.2, attack: 0.005, decay: 0.4, sustain: 0.7, release: 0.15, gate: 0.8 },
  },
  {
    id: 'rumble',
    name: 'Techno rumble',
    description: 'Short, dark and heavy: a sawtooth with a strong sub, the filter almost closed, and short notes that leave space for the kick.',
    patch: { wave: 'sawtooth', sub: 0.6, cutoff: 160, resonance: 0.35, envAmount: 0.35, envDecay: 0.08, attack: 0.002, decay: 0.15, sustain: 0.4, release: 0.1, gate: 0.6 },
  },
  {
    id: 'organ',
    name: 'Garage organ',
    description: 'A hollow square wave with a sub and short, bouncy notes, in the spirit of the organ basses of 90s UK garage and house.',
    patch: { wave: 'square', sub: 0.7, cutoff: 900, resonance: 0.1, envAmount: 0.2, envDecay: 0.1, attack: 0.002, decay: 0.12, sustain: 0.35, release: 0.06, gate: 0.5 },
  },
  {
    id: 'squelch',
    name: 'Squelch',
    description:
      'High resonance plus a strong filter envelope: every note says "yow". This is the road to acid. M4 adds a 303-style filter written in Rust.',
    patch: { wave: 'sawtooth', sub: 0, cutoff: 300, resonance: 0.8, envAmount: 0.65, envDecay: 0.25, attack: 0.002, decay: 0.25, sustain: 0.6, release: 0.05, gate: 0.7 },
  },
  {
    id: 'swell',
    name: 'Swell',
    description: 'A slow attack and a long release: notes fade in and hang after you let go. Too slow for a bassline, but the easiest way to hear what attack and release do.',
    patch: { wave: 'sawtooth', sub: 0.3, cutoff: 500, resonance: 0.2, envAmount: 0.3, envDecay: 0.8, attack: 0.3, decay: 0.5, sustain: 0.8, release: 0.6, gate: 1 },
  },
];

export const DEFAULT_PATCH: SynthPatch = { ...SOUND_PRESETS[0].patch };

/**
 * Chord sounds. Same synth, different settings: chords sit in the middle of
 * the keyboard, so they're shaped to leave the lows to the kick and bass.
 */
export const CHORD_SOUNDS: SoundPreset[] = [
  {
    id: 'pad',
    name: 'Warm pad',
    description: 'Slow fade-in, long tail, two detuned saws through a soft filter. A cushion under the beat: deep house and melodic techno.',
    patch: { wave: 'sawtooth', sub: 0, cutoff: 1400, resonance: 0.05, envAmount: 0.1, envDecay: 0.6, attack: 0.25, decay: 0.8, sustain: 0.8, release: 0.9, gate: 1, detune: 12 },
  },
  {
    id: 'stab',
    name: 'Chord stab',
    description: 'A short, bright hit: the filter snaps shut and the note is gone. The classic house and UK garage organ/stab chord, often on the offbeat.',
    patch: { wave: 'sawtooth', sub: 0, cutoff: 700, resonance: 0.2, envAmount: 0.45, envDecay: 0.12, attack: 0.002, decay: 0.18, sustain: 0.1, release: 0.12, gate: 0.6, detune: 8 },
  },
  {
    id: 'keys',
    name: 'Electric keys',
    description: 'A round triangle with a soft attack bump that decays away, a little like a Rhodes piano. Soulful and deep house chords.',
    patch: { wave: 'triangle', sub: 0, cutoff: 2500, resonance: 0, envAmount: 0.15, envDecay: 0.3, attack: 0.004, decay: 0.9, sustain: 0.35, release: 0.35, gate: 0.9, detune: 4 },
  },
  {
    id: 'dub',
    name: 'Dub chord',
    description: 'A dark, short chord meant to be drowned in delay and reverb: dub techno (Basic Channel style). Turn up the chords track\'s delay send.',
    patch: { wave: 'sawtooth', sub: 0, cutoff: 450, resonance: 0.3, envAmount: 0.3, envDecay: 0.15, attack: 0.003, decay: 0.25, sustain: 0.15, release: 0.2, gate: 0.5, detune: 6 },
  },
];

/** Lead sounds: single-note melodies and hooks above the chords. */
export const LEAD_SOUNDS: SoundPreset[] = [
  {
    id: 'pluck-lead',
    name: 'Pluck lead',
    description: 'A short, bright pluck: melodic house and progressive hooks. Sounds great with a delay send.',
    patch: { wave: 'sawtooth', sub: 0, cutoff: 900, resonance: 0.2, envAmount: 0.5, envDecay: 0.18, attack: 0.002, decay: 0.3, sustain: 0.2, release: 0.2, gate: 0.7, detune: 7 },
  },
  {
    id: 'flute',
    name: 'Soft lead',
    description: 'A gentle triangle that fades in a little: a breathy, flute-like line for deep and minimal tracks.',
    patch: { wave: 'triangle', sub: 0, cutoff: 3000, resonance: 0, envAmount: 0, envDecay: 0.2, attack: 0.04, decay: 0.4, sustain: 0.8, release: 0.25, gate: 0.85 },
  },
  {
    id: 'square-lead',
    name: 'Square lead',
    description: 'A hollow, retro square wave: chiptune-ish and cutting. Rave and electro hooks.',
    patch: { wave: 'square', sub: 0, cutoff: 1800, resonance: 0.15, envAmount: 0.2, envDecay: 0.15, attack: 0.003, decay: 0.3, sustain: 0.6, release: 0.12, gate: 0.75 },
  },
];

export const DEFAULT_CHORD_PATCH: SynthPatch = { ...CHORD_SOUNDS[0].patch };
export const DEFAULT_LEAD_PATCH: SynthPatch = { ...LEAD_SOUNDS[0].patch };

/** Knob ranges, for the UI and for the ear challenge. */
export const KNOBS = {
  sub: { min: 0, max: 1, step: 0.01 },
  cutoff: { min: 40, max: 8000, log: true },
  resonance: { min: 0, max: 1, step: 0.01 },
  envAmount: { min: 0, max: 1, step: 0.01 },
  envDecay: { min: 0.02, max: 1.5, log: true },
  attack: { min: 0.001, max: 1, log: true },
  decay: { min: 0.02, max: 2, log: true },
  sustain: { min: 0, max: 1, step: 0.01 },
  release: { min: 0.01, max: 2, log: true },
  gate: { min: 0.1, max: 1, step: 0.01 },
  detune: { min: 0, max: 30, step: 0.5 },
} as const;

export type KnobId = keyof typeof KNOBS;
