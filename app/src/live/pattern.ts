// TaalLab pattern language: a small subset of TidalCycles / Strudel "mini-notation".
//
// A pattern describes ONE CYCLE (one bar). Steps split the cycle evenly:
//   "x ~ x ~"        4 steps, hits on the 1st and 3rd     (~ = rest)
//   "[x x] x"        [ ] squeezes a group into one step
//   "x*4"            repeat 4 times within the step
//   "<x [x x]>"      alternate: a different choice each cycle
//   "x!3 ~"          ! repeats a step as separate steps (= "x x x ~")
//   "x?"  "x?0.3"    chance to drop the hit (50% / 30%), different every cycle
//   "x(3,8)"         Euclidean rhythm: 3 hits spread as evenly as possible over 8 slots
//   "x(3,8,2)"       ...rotated left by 2
//   "[x, ~ x]"       , layers patterns on top of each other
//
// Parsing turns the text into a tree (Node). query(node, cycle) returns the
// events for that cycle as fractions of the bar (0 = start, 1 = end). The
// scheduler turns those fractions into audio-clock times. This runs when code
// is applied or a bar is prepared, never per audio sample, so TypeScript is fine.

export type Node =
  | { kind: 'atom'; value: string }
  | { kind: 'rest' }
  | { kind: 'seq'; children: Node[] }
  | { kind: 'stack'; children: Node[] }
  | { kind: 'alt'; children: Node[] }
  | { kind: 'fast'; child: Node; times: number }
  | { kind: 'euclid'; child: Node; pulses: number; steps: number; rotation: number }
  | { kind: 'degrade'; child: Node; prob: number; id: number };

export interface PatternEvent {
  /** Start, as a fraction of the cycle (0..1). */
  start: number;
  /** Length, as a fraction of the cycle. */
  dur: number;
  value: string;
}

export class PatternError extends Error {
  constructor(
    message: string,
    /** 0-based character position in the pattern text. */
    public readonly pos: number,
  ) {
    super(message);
  }
}

const MAX_SUBDIVISION = 64;

// --- Parsing ------------------------------------------------------------------

export function parsePattern(src: string): Node {
  let i = 0;
  let nextId = 1;

  const peek = () => src[i];
  const skipWs = () => {
    while (i < src.length && /\s/.test(src[i])) i++;
  };
  const fail = (msg: string): never => {
    throw new PatternError(msg, i);
  };
  const seqOf = (steps: Node[]): Node => (steps.length === 1 ? steps[0] : { kind: 'seq', children: steps });

  function readInt(what: string): number {
    skipWs();
    const m = /^\d+/.exec(src.slice(i));
    if (!m) fail(`expected a whole number for ${what}`);
    i += m![0].length;
    skipWs();
    return Number(m![0]);
  }

  function expect(ch: string) {
    skipWs();
    if (peek() !== ch) fail(`expected "${ch}"`);
    i++;
  }

  /** Steps separated by spaces, optionally layered with commas, up to `closer`. */
  function parseSequence(closer: string | null): Node {
    const layers: Node[] = [];
    let steps: Node[] = [];
    for (;;) {
      skipWs();
      const c = peek();
      if (c === undefined) {
        if (closer) fail(`missing "${closer}"`);
        break;
      }
      if (c === closer) {
        i++;
        break;
      }
      if (c === ']' || c === '>') fail(`unexpected "${c}"`);
      if (c === ',') {
        if (steps.length === 0) fail('nothing before ","');
        layers.push(seqOf(steps));
        steps = [];
        i++;
        continue;
      }
      pushStep(steps);
    }
    if (steps.length === 0 && layers.length > 0) fail('nothing after ","');
    if (steps.length > 0) layers.push(seqOf(steps));
    if (layers.length === 0) return { kind: 'rest' };
    return layers.length === 1 ? layers[0] : { kind: 'stack', children: layers };
  }

  function parseAlt(): Node {
    const choices: Node[] = [];
    for (;;) {
      skipWs();
      const c = peek();
      if (c === undefined) fail('missing ">"');
      if (c === '>') {
        i++;
        break;
      }
      if (c === ',' || c === ']') fail(`"${c}" can't be used inside < >`);
      pushStep(choices);
    }
    if (choices.length === 0) fail('empty < >');
    return { kind: 'alt', children: choices };
  }

  function parseTerm(): Node {
    const c = peek();
    if (c === '[') {
      i++;
      return parseSequence(']');
    }
    if (c === '<') {
      i++;
      return parseAlt();
    }
    if (c === '~') {
      i++;
      return { kind: 'rest' };
    }
    const m = /^[A-Za-z][A-Za-z0-9#]*[\^-]*/.exec(src.slice(i)); // ^ and - mark accent/slide on acid notes
    if (!m) {
      if (c === '*' || c === '?' || c === '(' || c === '!') fail(`"${c}" must come right after a step, with no space (like x${c === '(' ? '(3,8)' : c + '2'})`);
      fail(`unexpected "${c}"`);
    }
    i += m![0].length;
    return { kind: 'atom', value: m![0].toLowerCase() };
  }

  /** Parse one step and add it to `list`; "step!n" adds it n times. */
  function pushStep(list: Node[]) {
    const node = parseStep();
    if (peek() !== '!') {
      list.push(node);
      return;
    }
    i++;
    const start = i;
    const m = /^\d+/.exec(src.slice(i));
    if (!m) fail('expected a whole number after "!"');
    i += m![0].length;
    const n = Number(m![0]);
    if (n < 1 || n > MAX_SUBDIVISION) {
      i = start;
      fail(`!${n}: use 1–${MAX_SUBDIVISION}`);
    }
    list.push(node);
    // Copies get fresh random ids, so "x?!4" drops independently in each copy.
    for (let k = 1; k < n; k++) list.push(renumber(node));
  }

  function renumber(node: Node): Node {
    switch (node.kind) {
      case 'atom':
      case 'rest':
        return node;
      case 'seq':
      case 'stack':
      case 'alt':
        return { ...node, children: node.children.map(renumber) };
      case 'fast':
      case 'euclid':
        return { ...node, child: renumber(node.child) };
      case 'degrade':
        return { ...node, child: renumber(node.child), id: nextId++ };
    }
  }

  /** A term followed by any modifiers: *n  ?  ?0.3  (k,n)  (k,n,r) */
  function parseStep(): Node {
    let node = parseTerm();
    for (;;) {
      const c = peek();
      if (c === '*') {
        i++;
        const start = i;
        const m = /^\d+/.exec(src.slice(i));
        if (!m) fail('expected a whole number after "*"');
        i += m![0].length;
        const n = Number(m![0]);
        if (n < 1 || n > MAX_SUBDIVISION) {
          i = start;
          fail(`*${n}: use 1–${MAX_SUBDIVISION}`);
        }
        node = { kind: 'fast', child: node, times: n };
      } else if (c === '?') {
        i++;
        let prob = 0.5;
        const m = /^(?:0?\.\d+|0|1(?:\.0*)?)/.exec(src.slice(i));
        if (m) {
          prob = Number(m[0]);
          i += m[0].length;
        }
        node = { kind: 'degrade', child: node, prob, id: nextId++ };
      } else if (c === '(') {
        i++;
        const pulses = readInt('hits');
        expect(',');
        const steps = readInt('slots');
        let rotation = 0;
        skipWs();
        if (peek() === ',') {
          i++;
          rotation = readInt('rotation');
        }
        expect(')');
        if (steps < 1 || steps > MAX_SUBDIVISION) fail(`(${pulses},${steps}): slots must be 1–${MAX_SUBDIVISION}`);
        if (pulses > steps) fail(`(${pulses},${steps}): can't have more hits than slots`);
        node = { kind: 'euclid', child: node, pulses, steps, rotation };
      } else {
        break;
      }
    }
    return node;
  }

  const tree = parseSequence(null);
  return tree;
}

// --- Querying -----------------------------------------------------------------

const mod = (a: number, n: number) => ((a % n) + n) % n;

function squeeze(events: PatternEvent[], offset: number, span: number): PatternEvent[] {
  return events.map((e) => ({ start: offset + e.start * span, dur: e.dur * span, value: e.value }));
}

/** Events for one cycle, sorted by start time. */
export function query(node: Node, cycle: number): PatternEvent[] {
  return queryNode(node, cycle).sort((a, b) => a.start - b.start);
}

function queryNode(node: Node, cycle: number): PatternEvent[] {
  switch (node.kind) {
    case 'atom':
      return [{ start: 0, dur: 1, value: node.value }];
    case 'rest':
      return [];
    case 'seq': {
      const n = node.children.length;
      return node.children.flatMap((ch, k) => squeeze(queryNode(ch, cycle), k / n, 1 / n));
    }
    case 'stack':
      return node.children.flatMap((ch) => queryNode(ch, cycle));
    case 'alt': {
      // Each choice keeps its own count of cycles, so nested < > alternate properly.
      const len = node.children.length;
      return queryNode(node.children[mod(cycle, len)], Math.floor(cycle / len));
    }
    case 'fast': {
      // Like playing the pattern n times faster: each repeat is the "next cycle" of the child.
      const out: PatternEvent[] = [];
      for (let r = 0; r < node.times; r++) {
        out.push(...squeeze(queryNode(node.child, cycle * node.times + r), r / node.times, 1 / node.times));
      }
      return out;
    }
    case 'euclid': {
      const hits = euclid(node.pulses, node.steps, node.rotation);
      const inner = queryNode(node.child, cycle);
      const out: PatternEvent[] = [];
      hits.forEach((hit, s) => {
        if (hit) out.push(...squeeze(inner, s / node.steps, 1 / node.steps));
      });
      return out;
    }
    case 'degrade':
      return queryNode(node.child, cycle).filter((_, k) => random(cycle, node.id, k) >= node.prob);
  }
}

/**
 * Euclidean rhythm (Bjorklund's algorithm): `pulses` hits spread as evenly as
 * possible over `steps` slots, rotated left by `rotation`. (3,8) gives
 * x . . x . . x . (the Cuban tresillo), and (4,16) is four-on-the-floor.
 */
export function euclid(pulses: number, steps: number, rotation = 0): boolean[] {
  if (pulses <= 0) return Array<boolean>(steps).fill(false);
  if (pulses >= steps) return Array<boolean>(steps).fill(true);
  let a: number[][] = Array.from({ length: pulses }, () => [1]);
  let b: number[][] = Array.from({ length: steps - pulses }, () => [0]);
  while (b.length > 1) {
    const m = Math.min(a.length, b.length);
    const joined = a.slice(0, m).map((g, k) => [...g, ...b[k]]);
    const rest = a.length > m ? a.slice(m) : b.slice(m);
    a = joined;
    b = rest;
  }
  const flat = [...a.flat(), ...b.flat()].map((v) => v === 1);
  const r = mod(rotation, steps);
  return [...flat.slice(r), ...flat.slice(0, r)];
}

/**
 * Seeded randomness: the same cycle always gives the same "random" result. So
 * the grid can show exactly what will play, and a re-scheduled bar never
 * changes its mind halfway through.
 */
export function random(cycle: number, id: number, k: number): number {
  let h = Math.imul(cycle | 0, 0x9e3779b1) ^ Math.imul(id, 0x85ebca77) ^ Math.imul(k + 1, 0xc2b2ae3d);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** True when the pattern is the same every cycle (no < > and no ?). */
export function isStatic(node: Node): boolean {
  switch (node.kind) {
    case 'alt':
    case 'degrade':
      return false;
    case 'atom':
    case 'rest':
      return true;
    case 'seq':
    case 'stack':
      return node.children.every(isStatic);
    case 'fast':
    case 'euclid':
      return isStatic(node.child);
  }
}

/** Every word used in a pattern (for validation, e.g. unknown note names or bols). */
export function atoms(node: Node): string[] {
  switch (node.kind) {
    case 'atom':
      return [node.value];
    case 'rest':
      return [];
    case 'seq':
    case 'stack':
    case 'alt':
      return node.children.flatMap(atoms);
    case 'fast':
    case 'euclid':
    case 'degrade':
      return atoms(node.child);
  }
}
