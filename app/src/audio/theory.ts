// Music theory for TaalLab: keys, scales and chords.
//
// A key is a home note (the root, e.g. A) plus a scale: the 7 notes that
// "belong". Chords built only from those notes always fit together, and those
// are the "diatonic" chords, numbered by the scale step they start on, in Roman
// numerals: in A minor, i = Am, iv = Dm, v = Em, VI = F, VII = G.
//
// In live code:
//   key    "a minor"
//   chords "<i vi iii vii>"      // Roman numerals: chords of the key
//   chords "<am7 fmaj7 dm9 g>"   // or chord names
//   chords "<i7 iv7>"            // 7 = add the 7th (one more scale note on top)

import { noteToMidi } from './engine';

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** Scales as semitone steps above the root. */
export const SCALES = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
} as const;

export type ScaleName = keyof typeof SCALES;

export const SCALE_INFO: Record<ScaleName, string> = {
  minor: 'Dark and emotional: most techno, deep house and UK garage.',
  major: 'Bright and happy: disco, classic and French house.',
  dorian: 'Minor but hopeful (a brighter 6th): soulful and deep house.',
  phrygian: 'Minor with a tense, dark 2nd: hard techno and industrial.',
};

export interface Key {
  /** Pitch class of the root, 0 = C … 11 = B. */
  root: number;
  scale: ScaleName;
}

/** "a minor", "f# dorian", "eb major" → Key. null if it isn't a key. */
export function parseKey(text: string): Key | null {
  const m = /^\s*([a-g])(#|b)?\s+(minor|major|dorian|phrygian)\s*$/i.exec(text);
  if (!m) return null;
  const pc = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1].toLowerCase() as 'c'];
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return { root: (pc + acc + 12) % 12, scale: m[3].toLowerCase() as ScaleName };
}

export function keyName(k: Key): string {
  return `${NOTE_NAMES[k.root]} ${k.scale}`;
}

/** True if a MIDI note is one of the key's 7 notes. */
export function inKey(midi: number, k: Key): boolean {
  return (SCALES[k.scale] as readonly number[]).includes((((midi - k.root) % 12) + 12) % 12);
}

/** The next note up (dir 1) or down (−1) that's in the key. */
export function stepInKey(midi: number, dir: 1 | -1, k: Key): number {
  let m = midi + dir;
  while (!inKey(m, k)) m += dir;
  return m;
}

// --- Chords -----------------------------------------------------------------

/** Chord qualities: intervals above the chord's root. */
const QUALITIES: Record<string, { intervals: number[]; label: string }> = {
  '': { intervals: [0, 4, 7], label: '' },
  m: { intervals: [0, 3, 7], label: 'm' },
  '7': { intervals: [0, 4, 7, 10], label: '7' },
  m7: { intervals: [0, 3, 7, 10], label: 'm7' },
  maj7: { intervals: [0, 4, 7, 11], label: 'maj7' },
  m9: { intervals: [0, 3, 7, 10, 14], label: 'm9' },
  maj9: { intervals: [0, 4, 7, 11, 14], label: 'maj9' },
  '9': { intervals: [0, 4, 7, 10, 14], label: '9' },
  dim: { intervals: [0, 3, 6], label: 'dim' },
  m7b5: { intervals: [0, 3, 6, 10], label: 'm7b5' },
  sus2: { intervals: [0, 2, 7], label: 'sus2' },
  sus4: { intervals: [0, 5, 7], label: 'sus4' },
  '6': { intervals: [0, 4, 7, 9], label: '6' },
  m6: { intervals: [0, 3, 7, 9], label: 'm6' },
};

export const CHORD_QUALITIES = Object.keys(QUALITIES);

const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii'];

export interface Chord {
  /** Display name, e.g. "Am7". */
  name: string;
  /** MIDI notes, voiced around the middle of the keyboard. */
  notes: number[];
  /** For Roman numerals: the numeral as it's usually written (VI, ii°…). */
  roman?: string;
}

/** Centre the chord sits around (A3): low enough to be warm, high enough to stay out of the bass. */
const VOICE_CENTRE = 57;

/**
 * Parse a chord word: a name (am7, fmaj7, c#m, g) or, with a key, a Roman
 * numeral (i, iv, vi, v7). Returns null if it isn't a chord.
 */
export function parseChord(word: string, key: Key | null): Chord | null {
  const w = word.toLowerCase();
  const roman = /^(vii|vi|v|iv|iii|ii|i)(7|9)?$/.exec(w);
  if (roman) {
    if (!key) return null;
    return diatonicChord(key, ROMAN.indexOf(roman[1]), roman[2] === '7' ? 4 : roman[2] === '9' ? 5 : 3);
  }
  const m = /^([a-g])(#|b)?(.*)$/.exec(w);
  if (!m || !(m[3] in QUALITIES)) return null;
  const root = noteToMidi(`${m[1]}${m[2] ?? ''}3`)!;
  const q = QUALITIES[m[3]];
  return {
    name: `${NOTE_NAMES[root % 12]}${q.label}`,
    notes: voice(q.intervals.map((i) => root + i)),
  };
}

/**
 * The chord on scale step `degree` (0-based) of a key, stacking every other
 * scale note: 3 notes = triad, 4 = seventh chord, 5 = ninth.
 */
export function diatonicChord(key: Key, degree: number, size = 3): Chord {
  const scale = SCALES[key.scale];
  const notes: number[] = [];
  for (let i = 0; i < size; i++) {
    const step = degree + 2 * i;
    notes.push(48 + key.root + scale[step % 7] + 12 * Math.floor(step / 7));
  }
  const intervals = notes.map((n) => n - notes[0]);
  const q = Object.entries(QUALITIES).find(([, v]) => v.intervals.join() === intervals.join());
  const quality = q?.[1].label ?? '';
  const rootPc = notes[0] % 12;
  // Roman numeral: upper case for major chords, lower for minor, ° for diminished.
  const third = intervals[1];
  const isDim = intervals[2] === 6;
  const base = ROMAN[degree];
  const roman = `${third === 4 ? base.toUpperCase() : base}${isDim ? '°' : ''}${size === 4 ? '7' : size === 5 ? '9' : ''}`;
  return { name: `${NOTE_NAMES[rootPc]}${quality}`, notes: voice(notes), roman };
}

/** Move the chord up or down whole octaves, and invert it, so it sits close to the centre. */
function voice(notes: number[]): number[] {
  let best = notes;
  let bestDist = Infinity;
  // Try every inversion (moving the lowest note up an octave) in a few octaves.
  for (let inv = 0; inv < notes.length; inv++) {
    const v = notes.map((n, i) => (i < inv ? n + 12 : n)).sort((a, b) => a - b);
    for (const shift of [-24, -12, 0, 12]) {
      const s = v.map((n) => n + shift);
      const mean = s.reduce((a, b) => a + b, 0) / s.length;
      const dist = Math.abs(mean - VOICE_CENTRE) + (s[0] < 45 ? 12 : 0); // keep chords out of the bass range
      if (dist < bestDist) {
        bestDist = dist;
        best = s;
      }
    }
  }
  return best;
}

/** All 7 diatonic chords of a key (triads), for the Harmony panel and the grid. */
export function keyChords(key: Key): Chord[] {
  return ROMAN.map((_, d) => diatonicChord(key, d, 3));
}

/** The order Shift/Alt-click steps through chord words in the grid. */
export const ROMAN_CYCLE = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii'];
export const NAME_CYCLE = ['am', 'c', 'dm', 'em', 'f', 'g', 'am7', 'fmaj7', 'dm9', 'em7'];
