// Offline rendering: play the groove into an OfflineAudioContext, which runs
// faster than real time and hands back the finished audio instead of playing it.
// It uses the same engine as live playback, Rust Drive included, so the WAV
// sounds exactly like what you hear.

import { AudioEngine, type EngineState } from './engine';
import { Scheduler, barSeconds, type GrooveSource } from './scheduler';

export const SAMPLE_RATE = 44100;

export interface RenderSettings {
  /** The scheduler's bar numbers to play, in order (source.bar(n) says what each one is). */
  cycles: number[];
  /**
   * How many of those bars are a warm-up, rendered and then thrown away.
   * Loops use 1 (see below); a song uses 0, because it starts from silence.
   */
  warmupBars: number;
  /** Extra seconds after the last bar so the final notes ring out (song) or 0 (loop). */
  tailSeconds: number;
  /** Every sound setting: levels (mute/solo applied), synths, mixer, effects, sample. */
  state: EngineState;
}

/**
 * Render bars to audio.
 *
 * Loops: sounds ring on past their step (open hats, claps, bass). If a loop
 * were rendered from silence, its start would lack the tails of the bar
 * before, and you'd hear a gap each time it restarts. So one extra bar (the
 * loop's last bar) is rendered first and thrown away: the kept audio starts
 * exactly as it would mid-song, and the end flows straight back into the start.
 *
 * Songs: start from silence like a real track, and get a tail at the end so
 * the last notes fade naturally instead of being cut off.
 *
 * Pass a plain snapshot, not live state, so edits made during the render can't
 * change it halfway.
 */
export async function render(source: GrooveSource, settings: RenderSettings): Promise<AudioBuffer> {
  const bar = barSeconds(source.bpm);
  const warmupSamples = Math.round(settings.warmupBars * bar * SAMPLE_RATE);
  const keptBars = settings.cycles.length - settings.warmupBars;
  const keptSamples = Math.round((keptBars * bar + settings.tailSeconds) * SAMPLE_RATE);

  const ctx = new OfflineAudioContext(2, warmupSamples + keptSamples, SAMPLE_RATE);
  const engine = await AudioEngine.create(ctx);
  engine.applyState(settings.state);

  // Book the music in small windows, each just before it plays, by pausing the
  // render there. In Chrome a node booked for later is processed on every block
  // while it waits for its start, so booking a whole song up front made work
  // grow with notes × length (a 2-minute song took minutes). With windows of
  // 1/8 bar, each note waits at most a beat or so.
  const WINDOWS = 8;
  const scheduler = new Scheduler(engine, source, () => {});
  const quantum = 128 / SAMPLE_RATE;
  settings.cycles.forEach((cycle, i) => {
    for (let k = 0; k < WINDOWS; k++) {
      const book = () => scheduler.bookWindow(cycle, i * bar, k / WINDOWS, (k + 1) / WINDOWS);
      const start = (i + k / WINDOWS) * bar;
      if (start < 0.06) {
        book();
        continue;
      }
      // Pause a little early, on a 128-sample block boundary (render quantum).
      const at = Math.floor((start - 0.05) / quantum) * quantum;
      void ctx.suspend(at).then(() => {
        book();
        return ctx.resume();
      });
    }
  });

  const rendered = await ctx.startRendering();

  const out = new AudioBuffer({ numberOfChannels: 2, length: keptSamples, sampleRate: SAMPLE_RATE });
  for (let c = 0; c < 2; c++) {
    out.copyToChannel(rendered.getChannelData(c).subarray(warmupSamples, warmupSamples + keptSamples), c);
  }
  return out;
}

/**
 * The bar numbers for a seamless loop of `bars` bars: `warmup` bars from the
 * end of the loop (so tails, reverb and echoes are already ringing), then 0..bars-1.
 */
export function loopCycles(bars: number, warmup = 1): number[] {
  const lead = Array.from({ length: warmup }, (_, i) => (((bars - warmup + i) % bars) + bars) % bars);
  return [...lead, ...Array.from({ length: bars }, (_, i) => i)];
}

/** Warm-up bars a loop needs so effect tails from the end are present at the start (1..8). */
export function warmupBarsFor(tailSeconds: number, bpm: number): number {
  return Math.min(8, Math.max(1, Math.ceil(tailSeconds / barSeconds(bpm)) + 1));
}
