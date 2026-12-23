// The sampler: record your voice (or the Casio, through the mic) or import an
// audio file, chop it into slices, and play the slices from the vox track.
//
//   vox "s1 ~ s3 [s2 s2]"   // s1 = first slice, s2 = second…
//   vox "x ~ ~ ~"           // x = the whole sample
//
// Chopping a vocal into short slices and re-arranging them is the sound of UK
// garage and house ("vocal chops"). Everything here is offline analysis of a
// finished recording (slicing, finding transients, trimming): no real-time
// DSP. Playback uses the browser's AudioBufferSourceNode.

export interface SampleSettings {
  /** Transpose in semitones (−12..12). Like a record sped up: higher = shorter. */
  pitch: number;
  /** Play slices backwards. */
  reverse: boolean;
  /** Volume 0..2 (recordings are often quiet). */
  gain: number;
  /** A new hit cuts off the one still playing (one voice), like a real chop. */
  choke: boolean;
  /** How the sample is cut: equal slices, or at each new syllable/hit. */
  chop: 'equal' | 'transients';
  /** Number of equal slices, or the most transient slices to find. */
  slices: number;
}

export const DEFAULT_SAMPLE_SETTINGS: SampleSettings = {
  pitch: 0,
  reverse: false,
  gain: 1,
  choke: true,
  chop: 'transients',
  slices: 8,
};

export const SLICE_COUNTS = [4, 8, 16, 32];

/** What the engine needs to play a sample. */
export interface SamplerVoice {
  buffer: AudioBuffer;
  /** The same audio backwards, made once (for Reverse). */
  reversed: AudioBuffer;
  /** Slice start times in seconds, ascending, first = 0. A slice ends where the next starts. */
  slices: number[];
  settings: SampleSettings;
}

/** A vox word → which slice (0-based), 'all' for x, or null if it isn't a sampler word. */
export function sliceWord(word: string): number | 'all' | null {
  const w = word.toLowerCase();
  if (w === 'x' || w === 'all') return 'all';
  const m = /^s(\d{1,2})$/.exec(w);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= 64 ? n - 1 : null;
}

/** Start and end (seconds, in forward time) of a slice. Slice numbers past the end wrap around. */
export function sliceRange(slices: number[], duration: number, which: number | 'all'): [number, number] {
  if (which === 'all' || slices.length === 0) return [0, duration];
  const k = which % slices.length;
  return [slices[k], slices[k + 1] ?? duration];
}

/** Equal slices: n pieces of the same length. Good for loops that are in time. */
export function equalSlices(duration: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => (i * duration) / n);
}

/** Mix all channels to one array (for analysis). */
function mono(buffer: { numberOfChannels: number; length: number; getChannelData(c: number): Float32Array }): Float32Array {
  const out = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const d = buffer.getChannelData(c);
    for (let i = 0; i < d.length; i++) out[i] += d[i] / buffer.numberOfChannels;
  }
  return out;
}

/**
 * Find transients: the moments a new syllable or hit starts, where loudness
 * jumps up. The audio is cut into 10 ms frames; a frame much louder than the
 * frames just before it is an onset. Keeps the `max` strongest, at least
 * 80 ms apart, so a word isn't cut into crumbs.
 */
export function transientSlices(
  buffer: { numberOfChannels: number; length: number; sampleRate: number; getChannelData(c: number): Float32Array },
  max: number,
): number[] {
  const data = mono(buffer);
  const frame = Math.max(1, Math.round(buffer.sampleRate * 0.01));
  const frames = Math.floor(data.length / frame);
  const rms = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let s = 0;
    for (let i = f * frame; i < (f + 1) * frame; i++) s += data[i] * data[i];
    rms[f] = Math.sqrt(s / frame);
  }
  const peak = rms.reduce((a, b) => Math.max(a, b), 0);
  if (peak === 0) return [0];

  // Onset strength: how much louder this frame is than the average of the 5 before.
  const candidates: { f: number; strength: number }[] = [];
  for (let f = 1; f < frames; f++) {
    let before = 0;
    const n = Math.min(5, f);
    for (let j = 1; j <= n; j++) before += rms[f - j];
    before /= n;
    const rise = rms[f] - before;
    if (rms[f] > peak * 0.08 && rise > peak * 0.05 && rms[f] > before * 1.6) candidates.push({ f, strength: rise });
  }
  const minGap = Math.round(0.08 / 0.01);
  const picked: number[] = [];
  for (const c of candidates.sort((a, b) => b.strength - a.strength)) {
    if (picked.length >= max) break;
    if (picked.every((p) => Math.abs(p - c.f) >= minGap)) picked.push(c.f);
  }
  // Start each slice a frame early so the attack isn't clipped off; the first slice always starts at 0.
  const starts = picked.map((f) => Math.max(0, (f - 1) * frame) / buffer.sampleRate).sort((a, b) => a - b);
  const out = [0];
  for (const s of starts) if (s - out[out.length - 1] >= 0.05) out.push(s);
  return out.slice(0, max);
}

/** Slices for a sample with the given settings. */
export function makeSlices(buffer: AudioBuffer, settings: SampleSettings): number[] {
  return settings.chop === 'equal' ? equalSlices(buffer.duration, settings.slices) : transientSlices(buffer, settings.slices);
}

/**
 * Cut silence off the start and end of a recording (the time between pressing
 * Record and starting to sing). Keeps 10 ms before the first sound.
 */
export function trimSilence(buffer: AudioBuffer, threshold = 0.02): AudioBuffer {
  const data = mono(buffer);
  let first = data.findIndex((v) => Math.abs(v) > threshold);
  if (first < 0) return buffer;
  let last = data.length - 1;
  while (last > first && Math.abs(data[last]) <= threshold) last--;
  first = Math.max(0, first - Math.round(buffer.sampleRate * 0.01));
  last = Math.min(data.length - 1, last + Math.round(buffer.sampleRate * 0.05));
  return copyRange(buffer, first, last + 1);
}

function copyRange(buffer: AudioBuffer, from: number, to: number): AudioBuffer {
  const out = new AudioBuffer({ numberOfChannels: buffer.numberOfChannels, length: Math.max(1, to - from), sampleRate: buffer.sampleRate });
  for (let c = 0; c < buffer.numberOfChannels; c++) out.copyToChannel(buffer.getChannelData(c).subarray(from, to), c);
  return out;
}

/** The same audio backwards. */
export function reverseBuffer(buffer: AudioBuffer): AudioBuffer {
  const out = new AudioBuffer({ numberOfChannels: buffer.numberOfChannels, length: buffer.length, sampleRate: buffer.sampleRate });
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const d = buffer.getChannelData(c).slice().reverse();
    out.copyToChannel(d, c);
  }
  return out;
}

/** Peak level (0..1) of a buffer, for the "too quiet" hint and to set the Gain. */
export function peakLevel(buffer: AudioBuffer): number {
  let p = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) for (const v of buffer.getChannelData(c)) p = Math.max(p, Math.abs(v));
  return p;
}

/** Min/max per pixel column, for drawing the waveform. */
export function waveformPeaks(buffer: AudioBuffer, columns: number): { min: Float32Array; max: Float32Array } {
  const data = mono(buffer);
  const min = new Float32Array(columns);
  const max = new Float32Array(columns);
  const per = data.length / columns;
  for (let x = 0; x < columns; x++) {
    let lo = 0;
    let hi = 0;
    for (let i = Math.floor(x * per); i < Math.min(data.length, Math.floor((x + 1) * per)); i++) {
      if (data[i] < lo) lo = data[i];
      if (data[i] > hi) hi = data[i];
    }
    min[x] = lo;
    max[x] = hi;
  }
  return { min, max };
}

// --- Keeping the sample across reloads (IndexedDB) ----------------------------
// The browser's built-in database. The sample is stored as raw PCM, so it
// never leaves your computer.

interface StoredSample {
  name: string;
  sampleRate: number;
  channels: Float32Array<ArrayBuffer>[];
  settings: SampleSettings;
}

const DB = 'taallab';
const STORE = 'samples';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveSample(name: string, buffer: AudioBuffer, settings: SampleSettings): Promise<void> {
  const db = await openDb();
  const value: StoredSample = {
    name,
    sampleRate: buffer.sampleRate,
    channels: Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c).slice()),
    settings,
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, 'vox');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function loadSavedSample(): Promise<{ name: string; buffer: AudioBuffer; settings: SampleSettings } | null> {
  const db = await openDb();
  const value = await new Promise<StoredSample | undefined>((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).get('vox');
    req.onsuccess = () => resolve(req.result as StoredSample | undefined);
    req.onerror = () => reject(req.error);
  });
  db.close();
  if (!value) return null;
  const buffer = new AudioBuffer({ numberOfChannels: value.channels.length, length: value.channels[0].length, sampleRate: value.sampleRate });
  value.channels.forEach((d, c) => buffer.copyToChannel(d, c));
  return { name: value.name, buffer, settings: { ...DEFAULT_SAMPLE_SETTINGS, ...value.settings } };
}

export async function forgetSample(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete('vox');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

// --- Recording ---------------------------------------------------------------

/**
 * Records from the microphone. The browser's voice-call processing (echo
 * cancellation, noise suppression, auto gain) is turned off: it's made for
 * calls and smears music. MediaRecorder captures compressed audio, which is
 * decoded back to samples when you stop.
 */
export class Recorder {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private source: MediaStreamAudioSourceNode | null = null;
  /** Taps the mic for the level meter. */
  analyser: AnalyserNode | null = null;

  async start(ctx: AudioContext): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    this.source = ctx.createMediaStreamSource(this.stream);
    this.analyser = new AnalyserNode(ctx, { fftSize: 1024 });
    this.source.connect(this.analyser); // not connected to the speakers: no feedback howl
    this.chunks = [];
    this.recorder = new MediaRecorder(this.stream);
    this.recorder.ondataavailable = (e) => {
      if (e.data.size) this.chunks.push(e.data);
    };
    this.recorder.start();
  }

  /** Current mic level 0..1 (peak of the last few milliseconds). */
  level(): number {
    if (!this.analyser) return 0;
    const d = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(d);
    let p = 0;
    for (const v of d) p = Math.max(p, Math.abs(v));
    return p;
  }

  /** Stop and decode what was recorded. */
  async stop(ctx: BaseAudioContext): Promise<AudioBuffer> {
    const rec = this.recorder;
    if (!rec) throw new Error('not recording');
    const done = new Promise<void>((resolve) => (rec.onstop = () => resolve()));
    rec.stop();
    await done;
    this.cancel();
    const bytes = await new Blob(this.chunks, { type: rec.mimeType }).arrayBuffer();
    return ctx.decodeAudioData(bytes);
  }

  /** Release the microphone (the browser's "recording" dot goes away). */
  cancel(): void {
    this.source?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.recorder = null;
    this.source = null;
    this.analyser = null;
  }
}
