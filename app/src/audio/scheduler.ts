// Look-ahead sequencer for patterns.
//
// JavaScript timers are imprecise, but the audio clock is sample-accurate. So
// every 25 ms a timer wakes up and books every event that falls within the next
// 100 ms on the audio clock. A busy UI can delay the timer without the beat
// ever drifting.
//
// A pattern describes one cycle (one bar) as fractions 0..1. The scheduler
// walks through each bar in small windows, asks each track's pattern for its
// events (once per bar, cached), applies swing and books the events.

import { noteToMidi, TRACK_IDS, type AudioEngine, type TrackId } from './engine';
import { query, type Node, type PatternEvent } from '../live/pattern';
import { parseAcidWord } from './acid';
import { parseChord, type Key } from './theory';

export const STEPS = 16; // grid resolution: one bar of 16th notes

/** What plays in one bar: each track's pattern, and which cycle of it (for < > and ?). */
export interface BarPlan {
  patterns: Partial<Record<TrackId, Node>>;
  cycle: number;
  /** The song's key, for Roman-numeral chords (i, iv, v…). */
  key?: Key | null;
}

/** What the scheduler reads on every tick (live, so edits apply immediately). */
export interface GrooveSource {
  bpm: number;
  /** 50 = straight, ~66 = triplet shuffle, 75 = maximum swing. */
  swing: number;
  /**
   * What to play in the scheduler's bar number `cycle` (counted from Play).
   * A loop just plays its patterns; song mode looks up the section. null = silence (song over).
   */
  bar(cycle: number): BarPlan | null;
  /**
   * Called as the scheduler starts preparing bar `cycle`, which begins at audio
   * time `time`. Queued code changes and song positions are decided here.
   */
  onCycle?(cycle: number, time: number): void;
}

const LOOKAHEAD_S = 0.1;
const TICK_MS = 25;
const DEFAULT_BASS_NOTE = 33; // A1

/** Seconds in one bar (4 beats). */
export function barSeconds(bpm: number): number {
  return (60 / bpm) * 4;
}

/**
 * Swing as a time warp. Within each pair of 16ths, the second one is pushed
 * later: with swing S%, it lands at S% of the pair instead of 50%. Hits in
 * between are stretched smoothly, so code with finer timing swings too.
 * 50% = straight, 66.7% = triplet feel, 75% = heavy shuffle.
 */
export function swingWarp(pos: number, swing: number): number {
  const u = pos * STEPS;
  const pair = Math.floor(u / 2);
  const f = u - 2 * pair; // 0..2 within the pair
  const s = swing / 100;
  const warped = f < 1 ? f * 2 * s : 2 * s + (f - 1) * (2 - 2 * s);
  return (2 * pair + warped) / STEPS;
}

export class Scheduler {
  private timer: ReturnType<typeof setInterval> | null = null;
  private cycle = 0;
  private cycleStart = 0;
  /** How far into the current bar has been booked (0..1, warped time). */
  private pos = 0;
  private cache = new Map<TrackId, { node: Node; cycle: number; events: PatternEvent[] }>();

  constructor(
    private readonly engine: AudioEngine,
    private readonly source: GrooveSource,
    /** Called for each 16th grid step as it's booked: lets the UI light up the step at `time`. */
    private readonly onStep: (step: number, time: number, cycle: number) => void,
  ) {}

  start(): void {
    if (this.timer) return;
    this.cycle = 0;
    this.pos = 0;
    this.cycleStart = this.engine.ctx.currentTime + 0.05;
    this.source.onCycle?.(0, this.cycleStart);
    this.tick();
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private tick(): void {
    const now = this.engine.ctx.currentTime;
    // If the tab was asleep and we fell more than a bar behind, skip ahead
    // rather than firing a burst of late notes.
    while (this.cycleStart + barSeconds(this.source.bpm) < now) this.nextCycle();

    const horizon = now + LOOKAHEAD_S;
    for (;;) {
      const bar = barSeconds(this.source.bpm);
      const end = Math.min(1, (horizon - this.cycleStart) / bar);
      if (end > this.pos) {
        this.bookWindow(this.cycle, this.cycleStart, this.pos, end);
        this.pos = end;
      }
      if (end < 1) break;
      this.nextCycle();
    }
  }

  private nextCycle(): void {
    this.cycleStart += barSeconds(this.source.bpm);
    this.cycle++;
    this.pos = 0;
    this.source.onCycle?.(this.cycle, this.cycleStart);
  }

  /**
   * Book whole bars at once, starting at `startTime`: one bar per entry in
   * `cycles` (which bar of the pattern to play). Used for offline rendering
   * (WAV export), where there is no real-time clock to wait for.
   */
  scheduleBars(startTime: number, cycles: number[]): number {
    const bar = barSeconds(this.source.bpm);
    cycles.forEach((c, i) => this.bookWindow(c, startTime + i * bar, 0, 1));
    return startTime + cycles.length * bar;
  }

  /** Book everything in bar `cycle` (starting at `cycleStart`) between positions [from, to) of the bar. */
  bookWindow(cycle: number, cycleStart: number, from: number, to: number): void {
    const plan = this.source.bar(cycle);
    if (!plan) return;
    const bar = barSeconds(this.source.bpm);
    const swing = this.source.swing;

    for (const track of TRACK_IDS) {
      const node = plan.patterns[track];
      if (!node) continue;
      for (const e of this.eventsFor(track, node, plan.cycle)) {
        const p = swingWarp(e.start, swing);
        if (p >= from && p < to) {
          // End of the step, swung the same way, so a slide ends exactly where the next note starts.
          const end = cycleStart + swingWarp(Math.min(1, e.start + e.dur), swing) * bar;
          this.play(track, e, cycleStart + p * bar, e.dur * bar, end, plan.key ?? null);
        }
      }
    }
    for (let k = 0; k < STEPS; k++) {
      const p = swingWarp(k / STEPS, swing);
      if (p >= from && p < to) this.onStep(k, cycleStart + p * bar, cycle);
    }
  }

  private eventsFor(track: TrackId, node: Node, cycle: number): PatternEvent[] {
    const hit = this.cache.get(track);
    if (hit && hit.node === node && hit.cycle === cycle) return hit.events;
    const events = query(node, cycle);
    this.cache.set(track, { node, cycle, events });
    return events;
  }

  private play(track: TrackId, e: PatternEvent, t: number, dur: number, end: number, key: Key | null): void {
    const eng = this.engine;
    switch (track) {
      case 'kick':
        return eng.kick(t);
      case 'clap':
        return eng.clap(t);
      case 'hat':
        return eng.hat(t, false);
      case 'openhat':
        return eng.hat(t, true);
      case 'bass':
        // The synth's Gate knob decides how much of the step the note holds.
        return eng.bass(t, noteToMidi(e.value) ?? DEFAULT_BASS_NOTE, dur);
      case 'tabla':
        return eng.tabla(t, e.value);
      case 'acid': {
        const n = parseAcidWord(e.value);
        if (n) eng.acidNote(t, end, n.midi, n.accent, n.slide);
        return;
      }
      case 'chords': {
        const c = parseChord(e.value, key);
        if (c) eng.chord(t, c.notes, dur);
        return;
      }
      case 'lead': {
        const midi = noteToMidi(e.value);
        if (midi !== null) eng.lead(t, midi, dur);
        return;
      }
      case 'vox':
        return eng.sample(t, e.value);
    }
  }
}
