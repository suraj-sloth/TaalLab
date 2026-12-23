import { describe, expect, it } from 'vitest';
import { euclid, parsePattern, query, PatternError } from './pattern';
import { cellsFor, compile, gridExact, partAt, patternFromCells, scenePatterns, setKeyLine, setTrackLine, songBars, type Patterns } from './program';
import { envelopeAt, envelopeHeld, SOUND_PRESETS, DEFAULT_PATCH } from '../audio/synth';
import { makeChallenge, makeAcidChallenge, CHALLENGE_KNOBS } from '../lib/challenge';
import { parseAcidWord } from '../audio/acid';
import { PRESETS } from '../lib/presets';
import { Scheduler, swingWarp, type GrooveSource } from '../audio/scheduler';
import type { AudioEngine } from '../audio/engine';
import { inKey, keyChords, parseChord, parseKey, stepInKey } from '../audio/theory';
import { equalSlices, sliceRange, sliceWord, transientSlices } from '../audio/sampler';

const xs = (b: boolean[]) => b.map((v) => (v ? 'x' : '.')).join('');
const starts = (src: string, cycle = 0) => query(parsePattern(src), cycle).map((e) => e.start);
const values = (src: string, cycle = 0) => query(parsePattern(src), cycle).map((e) => e.value);

describe('euclid', () => {
  it('spreads hits evenly', () => {
    expect(xs(euclid(3, 8))).toBe('x..x..x.');
    expect(xs(euclid(5, 8))).toBe('x.xx.xx.');
    expect(xs(euclid(4, 16))).toBe('x...x...x...x...');
    expect(xs(euclid(0, 4))).toBe('....');
    expect(xs(euclid(4, 4))).toBe('xxxx');
  });
  it('rotates', () => {
    expect(xs(euclid(3, 8, 2))).toBe('.x..x.x.');
  });
});

describe('pattern', () => {
  it('splits a cycle evenly between steps', () => {
    expect(starts('x ~ x ~')).toEqual([0, 0.5]);
    expect(starts('x x x')).toEqual([0, 1 / 3, 2 / 3]);
  });
  it('groups and repeats', () => {
    expect(starts('[x x] x')).toEqual([0, 0.25, 0.5]);
    expect(starts('x*4')).toEqual([0, 0.25, 0.5, 0.75]);
    expect(starts('[x ~ ~ ~]*4')).toEqual([0, 0.25, 0.5, 0.75]);
  });
  it('alternates one choice per cycle', () => {
    expect([0, 1, 2, 3].map((c) => values('<a1 c2 g1>', c)[0])).toEqual(['a1', 'c2', 'g1', 'a1']);
    // nested: an alternation inside a repeat advances within the bar
    expect(values('<a b>*4')).toEqual(['a', 'b', 'a', 'b']);
  });
  it('stacks layers', () => {
    expect(query(parsePattern('[x, ~ x]'), 0)).toHaveLength(2);
  });
  it('repeats steps with !', () => {
    expect(starts('x!3 ~')).toEqual([0, 0.25, 0.5]);
    expect([0, 1, 7, 8].map((c) => values('<a!7 b>', c)[0])).toEqual(['a', 'a', 'b', 'a']);
    // copies of a random step drop independently
    const node = parsePattern('x?!16');
    const patterns = Array.from({ length: 20 }, (_, c) => query(node, c).map((e) => e.start).join());
    expect(new Set(patterns).size).toBeGreaterThan(10);
  });
  it('drops events randomly but reproducibly', () => {
    const counts = Array.from({ length: 200 }, (_, c) => query(parsePattern('x*16?0.3'), c).length);
    expect(counts).toEqual(Array.from({ length: 200 }, (_, c) => query(parsePattern('x*16?0.3'), c).length));
    const mean = counts.reduce((a, b) => a + b, 0) / counts.length;
    expect(mean).toBeGreaterThan(16 * 0.6);
    expect(mean).toBeLessThan(16 * 0.8);
    expect(new Set(counts).size).toBeGreaterThan(3); // changes from bar to bar
  });
  it('reports errors with a position', () => {
    for (const bad of ['[x x', 'x ]', 'x(3)', 'x*0', '<>', 'x?2']) {
      expect(() => parsePattern(bad), bad).toThrow(PatternError);
    }
  });
});

describe('program', () => {
  it('compiles every preset without errors', () => {
    for (const p of PRESETS) expect(compile(p.code).errors, p.id).toEqual([]);
  });
  it('reports unknown tracks, bad notes and bad bols with line numbers', () => {
    const { errors } = compile('kick "x"\nsnare "x"\nbass "h9"\ntabla "dha boom"');
    expect(errors.map((e) => e.line)).toEqual([2, 3, 4]);
  });
  it('accepts aliases', () => {
    const { program, errors } = compile('bd "x"\nhh "x"\noh "x"\ncp "x"');
    expect(errors).toEqual([]);
    expect(Object.keys(program.shared).sort()).toEqual(['clap', 'hat', 'kick', 'openhat']);
  });
  it('round-trips the grid', () => {
    const cases: (string | null)[][] = [
      Array(16).fill(null),
      Array.from({ length: 16 }, (_, i) => (i % 4 === 0 ? 'x' : null)),
      Array.from({ length: 16 }, (_, i) => (i % 2 ? 'x' : null)),
      Array.from({ length: 16 }, (_, i) => ([0, 3, 6, 11, 14].includes(i) ? 'a1' : null)),
      ['dha', 'dhin', 'dhin', 'dha', 'dha', 'dhin', 'dhin', 'dha', 'dha', 'tin', 'tin', 'ta', 'ta', 'dhin', 'dhin', 'dha'],
    ];
    for (const vals of cases) {
      const text = patternFromCells(vals);
      const node = parsePattern(text);
      expect(gridExact(node), text).toBe(true);
      expect(cellsFor(node, 0).map((c) => (c.on ? c.value : null)), text).toEqual(vals);
    }
  });
  it('flags code-only rows', () => {
    expect(gridExact(parsePattern('x(3,8)'))).toBe(true); // lands on 16ths
    expect(gridExact(parsePattern('x x x'))).toBe(false); // triplets
    expect(gridExact(parsePattern('<x ~>'))).toBe(false);
    expect(gridExact(parsePattern('x?'))).toBe(false);
  });
  it('rewrites one line, keeping its alias and comment', () => {
    const code = '// hi\nbd  "x*4"   // four\nhat "x*8"';
    expect(setTrackLine(code, 'kick', '[x ~]*2')).toBe('// hi\nbd  "[x ~]*2"  // four\nhat "x*8"');
    expect(setTrackLine(code, 'bass', 'a1')).toBe(code + '\nbass  "a1"');
  });
});

describe('scheduler', () => {
  it('warps swing on pairs of 16ths', () => {
    expect(swingWarp(0, 66)).toBe(0);
    expect(swingWarp(1 / 16, 50)).toBeCloseTo(1 / 16);
    expect(swingWarp(1 / 16, 75)).toBeCloseTo(1.5 / 16);
    expect(swingWarp(2 / 16, 75)).toBeCloseTo(2 / 16);
  });

  const loop = (patterns: Patterns): GrooveSource => ({ bpm: 120, swing: 50, bar: (cycle) => ({ patterns, cycle }) });

  function fakeRun(source: GrooveSource, seconds: number) {
    const hits: { voice: string; t: number; arg?: unknown }[] = [];
    const ctx = { currentTime: 0 };
    const rec = (voice: string) => (t: number, arg?: unknown) => hits.push({ voice, t, arg });
    const engine = {
      ctx,
      kick: rec('kick'),
      clap: rec('clap'),
      hat: (t: number, open: boolean) => hits.push({ voice: open ? 'oh' : 'hat', t }),
      bass: (t: number, midi: number) => hits.push({ voice: 'bass', t, arg: midi }),
      tabla: rec('tabla'),
      acidNote: (t: number, end: number, midi: number, accent: boolean, slide: boolean) =>
        hits.push({ voice: 'acid', t, arg: { end, midi, accent, slide } }),
    } as unknown as AudioEngine;
    const steps: number[] = [];
    const s = new Scheduler(engine, source, (k) => steps.push(k));
    // Drive tick() by hand with a fake clock instead of real timers.
    (s as unknown as { cycleStart: number }).cycleStart = 0.05;
    const tick = () => (s as unknown as { tick(): void }).tick();
    for (ctx.currentTime = 0; ctx.currentTime < seconds; ctx.currentTime += 0.025) tick();
    return { hits, steps };
  }

  it('books four-on-the-floor exactly, with no duplicates', () => {
    const { hits, steps } = fakeRun(loop(compile('kick "x*4"').program.shared), 4.0);
    const t = hits.map((h) => h.t);
    expect(new Set(t).size).toBe(t.length);
    // 120 BPM = 0.5 s per beat, started at 0.05
    t.slice(0, 8).forEach((x, i) => expect(x).toBeCloseTo(0.05 + i * 0.5));
    expect(steps.slice(0, 18)).toEqual([...Array(16).keys(), 0, 1]);
  });

  it('swaps patterns on bar boundaries via onCycle', () => {
    const a = compile('kick "x"').program.shared;
    const b = compile('clap "x x"').program.shared;
    let current = a;
    const src: GrooveSource = {
      bpm: 120,
      swing: 50,
      bar: (cycle) => ({ patterns: current, cycle }),
      onCycle(c) {
        if (c === 1) current = b;
      },
    };
    const { hits } = fakeRun(src, 4.5); // 2 s per bar
    expect(hits.map((h) => `${h.voice}@${h.t.toFixed(2)}`).slice(0, 4)).toEqual([
      'kick@0.05',
      'clap@2.05',
      'clap@3.05',
      'clap@4.05',
    ]);
  });

  it('times acid steps so slides meet the next note exactly, swing included', () => {
    for (const swing of [50, 66]) {
      const { hits } = fakeRun({ ...loop(compile('acid "[a1- c2^ ~ x]*4"').program.shared), swing }, 2.2);
      const acid = hits.filter((h) => h.voice === 'acid').map((h) => ({ t: h.t, ...(h.arg as { end: number; midi: number; accent: boolean; slide: boolean }) }));
      expect(acid.slice(0, 3).map((n) => [n.midi, n.accent, n.slide])).toEqual([
        [33, false, true],
        [36, true, false],
        [33, false, false],
      ]);
      // the slide's end is the very moment the next note starts (so the gate never drops)
      expect(acid[0].end).toBe(acid[1].t);
    }
  });

  it('plays bass notes and tabla bols', () => {
    const { hits } = fakeRun(loop(compile('bass "a1 c2"\ntabla "dha"').program.shared), 1.5);
    expect(hits.filter((h) => h.voice === 'bass').map((h) => h.arg)).toEqual([33, 36]);
    expect(hits.filter((h) => h.voice === 'tabla').map((h) => h.arg)).toEqual(['dha']);
  });
});

describe('song mode', () => {
  const code = `hat "x*8"
scene intro
kick "x*4"
scene drop
kick "x*4"
hat "x*16"
bass "a1*4"
song "intro*8 drop*16 intro"`;

  it('compiles scenes with shared tracks', () => {
    const { program, errors } = compile(code);
    expect(errors).toEqual([]);
    expect(program.sceneNames).toEqual(['intro', 'drop']);
    expect(Object.keys(scenePatterns(program, 'intro')).sort()).toEqual(['hat', 'kick']);
    // the scene's own hat replaces the shared one
    expect(query(scenePatterns(program, 'drop').hat!, 0)).toHaveLength(16);
    expect(songBars(program)).toBe(25);
    expect(partAt(program, 7)?.scene).toBe('intro');
    expect(partAt(program, 8)).toEqual({ scene: 'drop', bars: 16, start: 8 });
    expect(partAt(program, 24)?.scene).toBe('intro');
    expect(partAt(program, 25)).toBeUndefined();
  });

  it('reports song errors', () => {
    const errs = (c: string) => compile(c).errors.map((e) => e.message);
    expect(errs('scene a\nkick "x"\nsong "a*4 b*4"')[0]).toMatch(/no scene called "b"/);
    expect(errs('scene a\nscene a')[0]).toMatch(/already defined/);
    expect(errs('scene')[0]).toMatch(/scene name/);
    expect(errs('scene a\nkick "x"\nkick "x"')[0]).toMatch(/already set/);
    expect(errs('kick "x"\nscene a\nkick "x"')).toEqual([]); // same track in shared and scene is fine
    expect(errs('scene a\nsong "a"\nsong "a"')[0]).toMatch(/song is already set/);
  });

  it('edits the right scene block from the grid', () => {
    expect(setTrackLine(code, 'kick', 'x*2', 'drop')).toContain('scene drop\nkick "x*2"');
    expect(setTrackLine(code, 'kick', 'x*2', 'intro')).toContain('scene intro\nkick "x*2"\nscene drop\nkick "x*4"');
    // a track the scene doesn't have yet is added inside that scene
    const added = setTrackLine(code, 'clap', '~ x', 'intro');
    expect(added).toContain('scene intro\nkick "x*4"\nclap  "~ x"\nscene drop');
    expect(compile(added).errors).toEqual([]);
    // shared block
    expect(setTrackLine(code, 'hat', 'x*4', null).startsWith('hat "x*4"\nscene intro')).toBe(true);
    expect(setTrackLine(code, 'openhat', 'x', null).startsWith('hat "x*8"\nopenhat "x"\nscene intro')).toBe(true);
  });
});

describe('synth', () => {
  const p = { ...DEFAULT_PATCH, attack: 0.1, decay: 0.3, sustain: 0.5, release: 0.6 };
  it('envelope rises, decays to sustain, releases to silence', () => {
    expect(envelopeHeld(0, p)).toBe(0);
    expect(envelopeHeld(0.05, p)).toBeCloseTo(0.5);
    expect(envelopeHeld(0.1, p)).toBeCloseTo(1);
    expect(envelopeHeld(0.1 + 0.3, p)).toBeCloseTo(0.5 + 0.5 * Math.exp(-3), 5); // ~95% of the way to sustain
    expect(envelopeHeld(5, p)).toBeCloseTo(0.5);
    const atRelease = envelopeAt(1, 1, p);
    expect(envelopeAt(1.6, 1, p)).toBeLessThan(atRelease * 0.003); // silent after `release`
  });
  it('every sound preset is in range', () => {
    for (const s of SOUND_PRESETS) {
      expect(s.patch.cutoff, s.id).toBeGreaterThanOrEqual(40);
      expect(s.patch.attack, s.id).toBeGreaterThan(0);
      expect(s.patch.gate, s.id).toBeLessThanOrEqual(1);
    }
  });
  it('ear challenge changes exactly the named knob', () => {
    for (const [i, k] of CHALLENGE_KNOBS.entries()) {
      for (const base of SOUND_PRESETS.map((s) => s.patch)) {
        const c = makeChallenge(base, () => (i + 0.5) / CHALLENGE_KNOBS.length);
        expect(c.knob).toBe(k.id);
        const changed = (Object.keys(c.a) as (keyof typeof c.a)[]).filter((key) => c.a[key] !== c.b[key]);
        expect(changed, `${k.id} on ${base.wave}`).toEqual([k.id]);
      }
    }
  });
});

describe('acid', () => {
  it('parses notes with accent and slide marks', () => {
    expect(parseAcidWord('c2')).toEqual({ midi: 36, accent: false, slide: false });
    expect(parseAcidWord('c2^')).toEqual({ midi: 36, accent: true, slide: false });
    expect(parseAcidWord('f#1-')).toEqual({ midi: 30, accent: false, slide: true });
    expect(parseAcidWord('a2^-')).toEqual({ midi: 45, accent: true, slide: true });
    expect(parseAcidWord('x-^')).toEqual({ midi: 33, accent: true, slide: true });
    expect(parseAcidWord('h2')).toBeNull();
  });
  it('validates acid lines', () => {
    expect(compile('acid "a1 c2^ [a2- g1] ~"').errors).toEqual([]);
    expect(compile('acid "a1 boom"').errors[0].message).toMatch(/isn't an acid note/);
    expect(compile('tb "x(3,8)"').errors).toEqual([]); // alias
    expect(compile('bass "a1^"').errors).toHaveLength(1); // marks are acid-only
  });
  it('ear challenge has exactly one accent or one audible slide', () => {
    for (let seed = 1; seed < 200; seed++) {
      let x = seed;
      const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647);
      const c = makeAcidChallenge(rnd);
      const marked = c.words.map((w, i) => (/[\^-]$/.test(w) ? i : -1)).filter((i) => i >= 0);
      expect(marked).toEqual([c.step]);
      if (c.kind === 'slide') {
        expect(c.step).toBeLessThan(7);
        expect(c.words[c.step].replace('-', '')).not.toBe(c.words[c.step + 1]);
      }
    }
  });
});

describe('theory', () => {
  const am = parseKey('a minor')!;
  it('parses keys', () => {
    expect(am).toEqual({ root: 9, scale: 'minor' });
    expect(parseKey('f# dorian')).toEqual({ root: 6, scale: 'dorian' });
    expect(parseKey('eb major')).toEqual({ root: 3, scale: 'major' });
    expect(parseKey('h minor')).toBeNull();
  });
  it('builds the chords of a key', () => {
    expect(keyChords(am).map((c) => `${c.roman}=${c.name}`).join(' ')).toBe(
      'i=Am ii°=Bdim III=C iv=Dm v=Em VI=F VII=G',
    );
    expect(keyChords(parseKey('c major')!).map((c) => c.name).join(' ')).toBe('C Dm Em F G Am Bdim');
    expect(parseChord('i7', am)!.name).toBe('Am7');
    expect(parseChord('vi7', am)!.name).toBe('Fmaj7');
    expect(parseChord('i9', am)!.name).toBe('Am9');
  });
  it('parses chord names and needs a key for numerals', () => {
    expect(parseChord('am7', null)!.name).toBe('Am7');
    expect(parseChord('fmaj7', null)!.name).toBe('Fmaj7');
    expect(parseChord('dm9', null)!.name).toBe('Dm9');
    expect(parseChord('c#m', null)!.name).toBe('C#m');
    expect(parseChord('zz', null)).toBeNull();
    expect(parseChord('iv', null)).toBeNull();
    // Am7 = A C E G, in some inversion.
    expect(parseChord('am7', null)!.notes.map((n) => n % 12).sort((a, b) => a - b)).toEqual([0, 4, 7, 9]);
  });
  it('voices chords in the middle of the keyboard', () => {
    for (const w of ['am', 'c', 'g', 'fmaj7', 'dm9', 'b', 'f#m7']) {
      const n = parseChord(w, null)!.notes;
      expect(n[0]).toBeGreaterThanOrEqual(45);
      expect(n[n.length - 1]).toBeLessThanOrEqual(72);
    }
  });
  it('steps through the scale', () => {
    expect(inKey(60, am)).toBe(true); // C
    expect(inKey(61, am)).toBe(false); // C#
    expect(stepInKey(57, 1, am)).toBe(59); // A → B
    expect(stepInKey(60, -1, am)).toBe(59); // C → B
  });
});

describe('harmony and vox tracks', () => {
  it('compiles a key and Roman-numeral chords', () => {
    const { program, errors } = compile('chords "<i iv vi7>"\nkey "a minor"\nlead "a4 c5"\nvox "s1 ~ x s3"');
    expect(errors).toEqual([]);
    expect(program.key).toEqual({ root: 9, scale: 'minor' });
    expect(Object.keys(program.shared).sort()).toEqual(['chords', 'lead', 'vox']);
  });
  it('explains numerals without a key, bad keys and bad words', () => {
    expect(compile('chords "i iv"').errors[0].message).toMatch(/needs a key/);
    expect(compile('key "h minor"').errors[0].message).toMatch(/isn't a key/);
    expect(compile('chords "am zz"').errors[0].message).toMatch(/isn't a chord/);
    expect(compile('lead "a"').errors[0].message).toMatch(/isn't a note/);
    expect(compile('vox "s0"').errors[0].message).toMatch(/isn't a slice/);
    expect(compile('key "a minor"\nkey "c major"').errors[0].message).toMatch(/already set/);
  });
  it('rewrites or adds the key line', () => {
    expect(setKeyLine('// hi\nkick "x"', 'c minor')).toBe('// hi\nkey   "c minor"\nkick "x"');
    expect(setKeyLine('key "a minor"  // home\nkick "x"', 'd dorian')).toBe('key "d dorian"  // home\nkick "x"');
    expect(setKeyLine('key "a minor"\nkick "x"', null)).toBe('kick "x"');
    // setTrackLine must not treat the key line as a track.
    expect(setTrackLine('key "a minor"', 'chords', 'i')).toBe('key "a minor"\nchords "i"');
  });
  it('schedules chords from the key', () => {
    const calls: number[][] = [];
    const eng = { ctx: { currentTime: 0 }, chord: (_t: number, notes: number[]) => calls.push(notes) } as unknown as AudioEngine;
    const { program } = compile('key "c major"\nchords "i v"');
    const src: GrooveSource = { bpm: 120, swing: 50, bar: () => ({ patterns: program.shared, cycle: 0, key: program.key }) };
    new Scheduler(eng, src, () => {}).bookWindow(0, 0, 0, 1);
    expect(calls.map((n) => n.map((m) => m % 12).sort((a, b) => a - b))).toEqual([
      [0, 4, 7],
      [2, 7, 11],
    ]);
  });
  it('builds every preset without errors', () => {
    for (const p of PRESETS) expect(compile(p.code).errors, p.id).toEqual([]);
  });
});

describe('sampler', () => {
  const fake = (data: Float32Array, sampleRate = 1000) => ({ numberOfChannels: 1, length: data.length, sampleRate, getChannelData: () => data });
  it('reads slice words', () => {
    expect(sliceWord('s1')).toBe(0);
    expect(sliceWord('S12')).toBe(11);
    expect(sliceWord('x')).toBe('all');
    expect(sliceWord('s0')).toBeNull();
    expect(sliceWord('s65')).toBeNull();
    expect(sliceWord('a1')).toBeNull();
  });
  it('slices evenly and wraps slice numbers', () => {
    expect(equalSlices(2, 4)).toEqual([0, 0.5, 1, 1.5]);
    expect(sliceRange([0, 0.5, 1, 1.5], 2, 3)).toEqual([1.5, 2]);
    expect(sliceRange([0, 0.5, 1, 1.5], 2, 5)).toEqual([0.5, 1]); // s6 of 4 slices = s2
    expect(sliceRange([0, 0.5], 2, 'all')).toEqual([0, 2]);
  });
  it('finds the start of each hit', () => {
    // 1 kHz "audio": silence, then three bursts at 0.2 s, 0.5 s and 0.8 s.
    const d = new Float32Array(1000);
    for (const start of [200, 500, 800]) for (let i = 0; i < 100; i++) d[start + i] = Math.sin(i) * (1 - i / 100);
    const s = transientSlices(fake(d), 8);
    expect(s[0]).toBe(0);
    expect(s.slice(1).map((t) => Math.round(t * 10) / 10)).toEqual([0.2, 0.5, 0.8]);
    expect(transientSlices(fake(d), 2).length).toBe(2);
  });
});
