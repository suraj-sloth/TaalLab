// A TaalLab live-code program: one line per track.
//
//   kick  "[x ~ ~ ~]*4"     // comments start with //
//   bass  "a1 ~ c2 [a1 g1]"
//   tabla "dha dhin dhin dha"
//
// Song mode: name sections with `scene`, then arrange them with `song`.
// Lines before the first scene are shared: they play in every scene that
// doesn't set that track itself.
//
//   hat   "[~ x]*8"          // shared
//   scene intro
//   kick  "x*4"
//   scene drop
//   kick  "x*4"
//   bass  "a1*4"
//   song "intro*8 drop*16"   // *n = n bars
//
// Harmony: set the key once, then chords can be Roman numerals of that key.
//
//   key    "a minor"
//   chords "<i vi iv v>"     // or names: "<am9 fmaj7 dm9 em7>"
//   lead   "a4 ~ c5 e5"
//   vox    "s1 ~ s3 s2"      // slices of your recorded/imported sample
//
// Also: converting between code and the 16-step grid, both ways.

import { BOLS, TRACK_IDS, noteToMidi, type TrackId } from '../audio/engine';
import { parseAcidWord } from '../audio/acid';
import { parseChord, parseKey, type Key } from '../audio/theory';
import { sliceWord } from '../audio/sampler';
import { PatternError, atoms, isStatic, parsePattern, query, type Node } from './pattern';

export type Patterns = Partial<Record<TrackId, Node>>;

export interface CodeError {
  /** 1-based line number. */
  line: number;
  /** 1-based column. */
  col: number;
  message: string;
}

/** One section of a song: which scene plays, for how many bars, starting at which bar. */
export interface SongPart {
  scene: string;
  bars: number;
  /** First bar of this part (0-based, counted from the start of the song). */
  start: number;
}

export interface Program {
  /** Tracks set before the first scene: they play everywhere (unless a scene sets the same track). */
  shared: Patterns;
  /** Each scene's own tracks. */
  scenes: Record<string, Patterns>;
  /** Scene names in the order they're written. */
  sceneNames: string[];
  /** The arrangement, or null if there is no song line. */
  song: SongPart[] | null;
  /** The key (from a `key "a minor"` line), or null. */
  key: Key | null;
}

export const EMPTY_PROGRAM: Program = { shared: {}, scenes: {}, sceneNames: [], song: null, key: null };

/** What actually plays in a scene: the shared tracks, with the scene's own tracks on top. */
export function scenePatterns(program: Program, scene: string | null): Patterns {
  if (!scene || !program.scenes[scene]) return program.shared;
  return { ...program.shared, ...program.scenes[scene] };
}

/** Total length of the song in bars (0 without a song). */
export function songBars(program: Program): number {
  const last = program.song?.at(-1);
  return last ? last.start + last.bars : 0;
}

/** The song part that contains bar `bar`, or undefined if past the end. */
export function partAt(program: Program, bar: number): SongPart | undefined {
  return program.song?.find((p) => bar >= p.start && bar < p.start + p.bars);
}

/** Track names and their short aliases (the Tidal/Strudel-style names work too). */
export const TRACK_NAMES: Record<string, TrackId> = {
  kick: 'kick',
  bd: 'kick',
  clap: 'clap',
  cp: 'clap',
  hat: 'hat',
  hh: 'hat',
  openhat: 'openhat',
  oh: 'openhat',
  bass: 'bass',
  tabla: 'tabla',
  acid: 'acid',
  tb: 'acid',
  chords: 'chords',
  chord: 'chords',
  ch: 'chords',
  lead: 'lead',
  melody: 'lead',
  vox: 'vox',
  vocal: 'vox',
  sample: 'vox',
};

const LINE = /^(\s*)([A-Za-z]+)(\s+)"([^"]*)"\s*(\/\/.*)?$/;
const SCENE = /^\s*scene(?:\s+([A-Za-z][\w-]*))?\s*(\/\/.*)?$/;
const SONG_PART = /^([A-Za-z][\w-]*)(?:\*(\d+))?$/;
const MAX_SONG_BARS = 1024;

/** Compile a whole program. Tracks that aren't mentioned stay silent. */
export function compile(code: string): { program: Program; errors: CodeError[] } {
  const program: Program = { shared: {}, scenes: {}, sceneNames: [], song: null, key: null };
  const errors: CodeError[] = [];
  let keyLine = 0;
  // The key applies everywhere, so find it first: a chords line above it can still use numerals.
  code.split('\n').forEach((raw) => {
    const m = LINE.exec(raw);
    if (m && m[2].toLowerCase() === 'key' && !program.key) program.key = parseKey(m[4]);
  });
  let current: Patterns = program.shared;
  let seen = new Map<TrackId, number>();
  let songLine: { line: number; col: number; src: string } | null = null;
  const sceneLines = new Map<string, number>();

  code.split('\n').forEach((raw, idx) => {
    const lineNo = idx + 1;
    const withoutComment = raw.replace(/\/\/.*$/, '');
    if (withoutComment.trim() === '') return;

    if (/^\s*scene\b/.test(raw)) {
      const m = SCENE.exec(raw);
      if (!m || !m[1]) {
        errors.push({ line: lineNo, col: 1, message: 'expected: scene name   e.g.  scene drop' });
        return;
      }
      const name = m[1].toLowerCase();
      if (sceneLines.has(name)) {
        errors.push({ line: lineNo, col: 1, message: `scene "${name}" is already defined on line ${sceneLines.get(name)}` });
        return;
      }
      sceneLines.set(name, lineNo);
      program.sceneNames.push(name);
      current = program.scenes[name] = {};
      seen = new Map();
      return;
    }

    const m = LINE.exec(raw);
    if (!m) {
      errors.push({ line: lineNo, col: 1, message: 'expected: track "pattern"   e.g.  kick "x ~ x ~"' });
      return;
    }
    const [, indent, name, gap, src] = m;
    const patternCol = indent.length + name.length + gap.length + 2; // +1 for the quote, +1 for 1-based

    if (name.toLowerCase() === 'song') {
      if (songLine) {
        errors.push({ line: lineNo, col: indent.length + 1, message: `the song is already set on line ${songLine.line}` });
        return;
      }
      songLine = { line: lineNo, col: patternCol, src };
      return;
    }

    if (name.toLowerCase() === 'key') {
      if (keyLine) {
        errors.push({ line: lineNo, col: indent.length + 1, message: `the key is already set on line ${keyLine}` });
        return;
      }
      keyLine = lineNo;
      if (!parseKey(src)) errors.push({ line: lineNo, col: patternCol, message: `"${src}" isn't a key. Write a note and a scale, e.g. "a minor", "f# dorian", "c major", "e phrygian"` });
      return;
    }

    const track = TRACK_NAMES[name.toLowerCase()];
    if (!track) {
      errors.push({
        line: lineNo,
        col: indent.length + 1,
        message: `unknown track "${name}". Use one of: ${TRACK_IDS.join(', ')} (or scene / song / key)`,
      });
      return;
    }
    if (seen.has(track)) {
      errors.push({ line: lineNo, col: indent.length + 1, message: `${track} is already set on line ${seen.get(track)}` });
      return;
    }
    seen.set(track, lineNo);
    const result = compileTrack(track, src, program.key);
    if ('error' in result) {
      errors.push({ line: lineNo, col: patternCol + result.pos, message: result.error });
      return;
    }
    current[track] = result.node;
  });

  if (songLine) {
    const { line, col, src } = songLine as { line: number; col: number; src: string };
    const song = compileSong(src, program.sceneNames);
    if ('error' in song) errors.push({ line, col: col + song.pos, message: song.error });
    else program.song = song.parts;
  }

  return { program, errors };
}

/** Parse a song line: scene names, each optionally *bars (default 1 bar). */
export function compileSong(src: string, scenes: string[]): { parts: SongPart[] } | { error: string; pos: number } {
  const parts: SongPart[] = [];
  let start = 0;
  const re = /\S+/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const tok = SONG_PART.exec(m[0]);
    if (!tok) return { error: `"${m[0]}": write a scene name, optionally with *bars, e.g. drop*16`, pos: m.index };
    const scene = tok[1].toLowerCase();
    if (!scenes.includes(scene)) {
      return {
        error: scenes.length
          ? `no scene called "${scene}". Scenes: ${scenes.join(', ')}`
          : `no scene called "${scene}". Define one first with: scene ${scene}`,
        pos: m.index,
      };
    }
    const bars = tok[2] ? Number(tok[2]) : 1;
    if (bars < 1) return { error: `${m[0]}: a part needs at least 1 bar`, pos: m.index };
    parts.push({ scene, bars, start });
    start += bars;
    if (start > MAX_SONG_BARS) return { error: `songs can be up to ${MAX_SONG_BARS} bars`, pos: m.index };
  }
  if (parts.length === 0) return { error: 'the song is empty. List scenes, e.g. "intro*8 drop*16"', pos: 0 };
  return { parts };
}

/** Parse and validate one track's pattern. */
export function compileTrack(track: TrackId, src: string, key: Key | null = null): { node: Node } | { error: string; pos: number } {
  let node: Node;
  try {
    node = parsePattern(src);
  } catch (err) {
    if (err instanceof PatternError) return { error: err.message, pos: err.pos };
    throw err;
  }
  for (const word of atoms(node)) {
    if (track === 'bass' && word !== 'x' && noteToMidi(word) === null) {
      return { error: `"${word}" isn't a note. Use names like a1, c2, f#1, eb2 (or x for A1)`, pos: src.toLowerCase().indexOf(word) };
    }
    if (track === 'acid' && parseAcidWord(word) === null) {
      return {
        error: `"${word}" isn't an acid note. Use names like a1, c2, f#1 (or x for A1), with ^ for accent and - for slide: c2^-`,
        pos: src.toLowerCase().indexOf(word),
      };
    }
    if (track === 'chords' && parseChord(word, key) === null) {
      const numeral = /^(vii|vi|v|iv|iii|ii|i)(7|9)?$/i.test(word);
      return {
        error: numeral
          ? `"${word}" is a Roman numeral, which needs a key. Add a line like: key "a minor"`
          : `"${word}" isn't a chord. Use names like am, c, fmaj7, dm9, g7, or numerals like i iv v vi (with a key)`,
        pos: src.toLowerCase().indexOf(word.toLowerCase()),
      };
    }
    if (track === 'lead' && noteToMidi(word) === null) {
      return { error: `"${word}" isn't a note. Use names with an octave, like a4, c5, e5, f#4`, pos: src.toLowerCase().indexOf(word.toLowerCase()) };
    }
    if (track === 'vox' && sliceWord(word) === null) {
      return { error: `"${word}" isn't a slice. Use s1, s2… (slices of your sample) or x for the whole sample`, pos: src.toLowerCase().indexOf(word.toLowerCase()) };
    }
    if (track === 'tabla' && !BOLS.includes(word)) {
      return { error: `"${word}" isn't a known bol. Try: ${BOLS.join(' ')}`, pos: src.toLowerCase().indexOf(word) };
    }
  }
  return { node };
}

// --- Grid ↔ code ----------------------------------------------------------------

export const GRID_STEPS = 16;

export interface Cell {
  on: boolean;
  /** Word that plays here: "x", a note name or a bol. */
  value: string;
  /** True when the code puts more than one hit, or a hit between 16ths, in this cell. */
  offGrid: boolean;
}

/** What one track plays in a given cycle, folded onto 16 cells. */
export function cellsFor(node: Node | undefined, cycle: number): Cell[] {
  const cells: Cell[] = Array.from({ length: GRID_STEPS }, () => ({ on: false, value: '', offGrid: false }));
  if (!node) return cells;
  for (const e of query(node, cycle)) {
    const pos = e.start * GRID_STEPS;
    const k = Math.min(GRID_STEPS - 1, Math.floor(pos + 1e-9));
    const exact = Math.abs(pos - Math.round(pos)) < 1e-9;
    const cell = cells[k];
    if (cell.on) cell.offGrid = true;
    else {
      cell.on = true;
      cell.value = e.value;
      cell.offGrid = !exact;
    }
  }
  return cells;
}

/** True when the grid can show this pattern exactly: same every bar, hits only on 16ths. */
export function gridExact(node: Node | undefined): boolean {
  if (!node) return true;
  return isStatic(node) && cellsFor(node, 0).every((c) => !c.offGrid);
}

/**
 * Write 16 cells as pattern text, grouped by beat so it's readable:
 *   [x ~ ~ ~]*4                    every beat the same
 *   [~ ~ x ~ ~ ~ ~ x]*2            two-beat pattern repeated
 *   [x ~ ~ ~] ~ [~ ~ x ~] ~        otherwise, one [ ] per beat (~ = empty beat)
 */
export function patternFromCells(values: (string | null)[]): string {
  const tok = values.map((v) => v ?? '~');
  const beats = [0, 1, 2, 3].map((b) => tok.slice(b * 4, b * 4 + 4));
  const beatText = beats.map((g) => (g.every((t) => t === '~') ? '~' : g.join(' ')));
  if (beatText.every((t) => t === '~')) return '~';
  if (beatText.every((t) => t === beatText[0])) return `[${beatText[0]}]*4`;
  if (beatText[0] === beatText[2] && beatText[1] === beatText[3]) return `[${beats[0].join(' ')} ${beats[1].join(' ')}]*2`;
  return beatText.map((t) => (t === '~' ? '~' : `[${t}]`)).join(' ');
}

/** Line ranges [start, end) of the shared block (scene = null) or a scene's block. */
function blockRange(lines: string[], scene: string | null): { start: number; end: number; header: number } | null {
  const headers: { name: string; line: number }[] = [];
  lines.forEach((l, i) => {
    const m = SCENE.exec(l);
    if (m && m[1]) headers.push({ name: m[1].toLowerCase(), line: i });
  });
  if (scene === null) return { start: 0, end: headers[0]?.line ?? lines.length, header: -1 };
  const k = headers.findIndex((h) => h.name === scene);
  if (k < 0) return null;
  return { start: headers[k].line + 1, end: headers[k + 1]?.line ?? lines.length, header: headers[k].line };
}

/**
 * Put `pattern` on the line for `track` and keep everything else (comments,
 * other tracks, the name or alias already used). Adds a line if the track
 * isn't there yet. With `scene`, only that scene's block is changed.
 */
export function setTrackLine(code: string, track: TrackId, pattern: string, scene: string | null = null): string {
  const lines = code.split('\n');
  const range = blockRange(lines, scene);
  if (!range) return code;
  let lastTrackLine = -1;
  for (let i = range.start; i < range.end; i++) {
    const m = LINE.exec(lines[i]);
    if (!m || m[2].toLowerCase() === 'song' || m[2].toLowerCase() === 'key') continue;
    lastTrackLine = i;
    if (TRACK_NAMES[m[2].toLowerCase()] === track) {
      const [, indent, name, gap, , comment] = m;
      lines[i] = `${indent}${name}${gap}"${pattern}"${comment ? '  ' + comment : ''}`;
      return lines.join('\n');
    }
  }
  const newLine = `${track.padEnd(5)} "${pattern}"`;
  if (scene === null && range.end === lines.length && lastTrackLine < 0) {
    // No scenes and no tracks yet: add at the end.
    const trimmed = code.replace(/\s+$/, '');
    return `${trimmed}${trimmed ? '\n' : ''}${newLine}`;
  }
  let at: number;
  if (lastTrackLine >= 0) at = lastTrackLine + 1;
  else if (scene !== null) at = range.header + 1;
  else {
    // Shared block with no tracks: after its last non-blank line, before the first scene.
    at = range.end;
    while (at > range.start && lines[at - 1].trim() === '') at--;
  }
  lines.splice(at, 0, newLine);
  return lines.join('\n');
}

/** Set the key line (`key "a minor"`), or add one at the top (after leading comments). null removes it. */
export function setKeyLine(code: string, key: string | null): string {
  const lines = code.split('\n');
  const i = lines.findIndex((l) => {
    const m = LINE.exec(l);
    return m && m[2].toLowerCase() === 'key';
  });
  if (i >= 0) {
    if (key === null) lines.splice(i, 1);
    else {
      const m = LINE.exec(lines[i])!;
      lines[i] = `${m[1]}${m[2]}${m[3]}"${key}"${m[5] ? '  ' + m[5] : ''}`;
    }
    return lines.join('\n');
  }
  if (key === null) return code;
  let at = 0;
  while (at < lines.length && /^\s*\/\//.test(lines[at])) at++;
  lines.splice(at, 0, `key   "${key}"`);
  return lines.join('\n');
}
