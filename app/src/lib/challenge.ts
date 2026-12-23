// Ear challenge: "Which knob changed?"
// A plays your current sound; B is the same sound with ONE knob moved a lot.
// Listening for the difference trains you to hear what each knob does.

import type { SynthPatch, Wave } from '../audio/synth';

export type ChallengeKnob = 'wave' | 'sub' | 'cutoff' | 'resonance' | 'envAmount' | 'attack' | 'release' | 'gate';

export const CHALLENGE_KNOBS: { id: ChallengeKnob; label: string }[] = [
  { id: 'wave', label: 'Wave' },
  { id: 'sub', label: 'Sub' },
  { id: 'cutoff', label: 'Cutoff' },
  { id: 'resonance', label: 'Resonance' },
  { id: 'envAmount', label: 'Env amount' },
  { id: 'attack', label: 'Attack' },
  { id: 'release', label: 'Release' },
  { id: 'gate', label: 'Gate' },
];

export interface Challenge {
  knob: ChallengeKnob;
  a: SynthPatch;
  b: SynthPatch;
  /** What changed and what to listen for, shown after you answer. */
  explanation: string;
}

const WAVE_NAMES: Record<Wave, string> = { sawtooth: 'sawtooth', square: 'square', triangle: 'triangle', sine: 'sine' };

/** Make a challenge from your current sound. `rnd` is injectable for tests. */
export function makeChallenge(base: SynthPatch, rnd: () => number = Math.random): Challenge {
  const knob = CHALLENGE_KNOBS[Math.floor(rnd() * CHALLENGE_KNOBS.length)].id;
  const a = { ...base };
  const b = { ...base };
  let explanation = '';

  switch (knob) {
    case 'wave': {
      // Sine and triangle sound alike, so jump to a clearly different family.
      const options: Wave[] = base.wave === 'sine' || base.wave === 'triangle' ? ['sawtooth', 'square'] : ['sine', 'triangle', base.wave === 'sawtooth' ? 'square' : 'sawtooth'];
      b.wave = options[Math.floor(rnd() * options.length)];
      // A closed filter hides the wave's harmonics, so open it a bit for both.
      if (a.cutoff < 600) a.cutoff = b.cutoff = 600;
      explanation = `The wave changed: ${WAVE_NAMES[a.wave]} → ${WAVE_NAMES[b.wave]}. Saw = bright and buzzy (all harmonics), square = hollow (odd harmonics), triangle = soft, sine = pure (no harmonics).`;
      break;
    }
    case 'sub':
      b.sub = base.sub < 0.3 ? 0.9 : 0;
      explanation = `The sub changed: ${pct(a.sub)} → ${pct(b.sub)}. A sine one octave below adds weight you feel more than hear. Listen on headphones: the low end gets ${b.sub > a.sub ? 'heavier' : 'thinner'}, but the brightness stays the same.`;
      break;
    case 'cutoff':
      b.cutoff = base.cutoff * 4 <= 8000 ? base.cutoff * 4 : base.cutoff / 4;
      explanation = `The cutoff changed: ${hz(a.cutoff)} → ${hz(b.cutoff)} (two octaves). B is ${b.cutoff > a.cutoff ? 'brighter, more open' : 'darker, more muffled'}, as if a blanket was ${b.cutoff > a.cutoff ? 'lifted off' : 'put over'} the speaker.`;
      break;
    case 'resonance':
      b.resonance = base.resonance < 0.5 ? 0.85 : 0.05;
      explanation = `The resonance changed: ${pct(a.resonance)} → ${pct(b.resonance)}. High resonance adds a whistling, nasal peak at the cutoff, the "squelch" or "yow" of acid.`;
      break;
    case 'envAmount':
      b.envAmount = base.envAmount < 0.4 ? Math.min(1, base.envAmount + 0.5) : Math.max(0, base.envAmount - 0.5);
      explanation = `The filter envelope amount changed: ${pct(a.envAmount)} → ${pct(b.envAmount)}. More amount = each note starts brighter and closes down ("pew", "wow"). Less = every note has the same tone.`;
      break;
    case 'attack':
      b.attack = base.attack < 0.05 ? 0.2 : 0.003;
      explanation = `The attack changed: ${ms(a.attack)} → ${ms(b.attack)}. A slow attack fades each note in (soft, swelling); a fast one starts with a hard edge (punchy).`;
      break;
    case 'release':
      b.release = base.release < 0.2 ? 0.7 : 0.03;
      explanation = `The release changed: ${ms(a.release)} → ${ms(b.release)}. A long release lets notes hang after they end, blurring them together; a short one cuts them off cleanly. Listen to the gaps and the last note.`;
      break;
    case 'gate':
      b.gate = base.gate > 0.6 ? 0.25 : 0.95;
      explanation = `The gate (note length) changed: ${pct(a.gate)} → ${pct(b.gate)} of each step. Short = staccato and bouncy with gaps; long = legato, notes join up.`;
      break;
  }
  return { knob, a, b, explanation };
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const hz = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : `${Math.round(v)} Hz`);
const ms = (v: number) => (v >= 1 ? `${v.toFixed(2)} s` : `${Math.round(v * 1000)} ms`);

// --- Acid ear challenge: "spot the accent / slide" -------------------------------

export interface AcidChallenge {
  kind: 'accent' | 'slide';
  /** The step (0-based) with the accent, or the step that slides into the next. */
  step: number;
  /** The phrase as acid words, e.g. ["a1", "c2^", "a1-", ...]. */
  words: string[];
}

const ACID_NOTES = ['a1', 'c2', 'd2', 'e2', 'g2', 'a2'];

/** An 8-step phrase where exactly one step is accented, or exactly one step slides. */
export function makeAcidChallenge(rnd: () => number = Math.random): AcidChallenge {
  const pick = () => ACID_NOTES[Math.floor(rnd() * ACID_NOTES.length)];
  const kind = rnd() < 0.5 ? 'accent' : 'slide';
  const notes = Array.from({ length: 8 }, pick);
  // A slide needs somewhere to go: steps 0..6, into a different pitch so the glide is audible.
  const step = Math.floor(rnd() * (kind === 'slide' ? 7 : 8));
  if (kind === 'slide') while (notes[step + 1] === notes[step]) notes[step + 1] = pick();
  const words = notes.map((n, i) => (i === step ? n + (kind === 'accent' ? '^' : '-') : n));
  return { kind, step, words };
}
