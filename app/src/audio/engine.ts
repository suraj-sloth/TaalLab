// TaalLab audio engine.
//
// Every sound here is built from the browser's built-in Web Audio parts
// (oscillators, filters, gains): native code with no garbage-collector clicks.
// Rule from PLAN.md: no real-time custom sound code in JS/TS. Custom DSP lives
// in Rust (engine/) and runs in AudioWorklets (see the Drive below).

export type TrackId = 'kick' | 'clap' | 'hat' | 'openhat' | 'bass' | 'tabla' | 'acid' | 'chords' | 'lead' | 'vox';

export const TRACK_IDS: TrackId[] = ['kick', 'clap', 'hat', 'openhat', 'bass', 'tabla', 'acid', 'chords', 'lead', 'vox'];

/** Per-track mixer settings beyond the volume fader. */
export interface MixSettings {
  /** −1 = left … 0 = centre … 1 = right. */
  pan: Record<TrackId, number>;
  /** How much of the track is sent to the shared reverb, 0..1. */
  reverb: Record<TrackId, number>;
  /** How much of the track is sent to the shared delay, 0..1. */
  delay: Record<TrackId, number>;
}

/** The shared effects that the sends feed. */
export interface FxSettings {
  /** Reverb length in seconds (how long the "room" rings). */
  reverbSize: number;
  /** Delay time in beats: 0.75 = a dotted 8th, the classic house/techno echo. */
  delayBeats: number;
  /** How much of each echo is fed back for the next one, 0..0.9 (more = more repeats). */
  delayFeedback: number;
}

export const DEFAULT_FX: FxSettings = { reverbSize: 2.2, delayBeats: 0.75, delayFeedback: 0.4 };

export const DELAY_CHOICES: { beats: number; label: string }[] = [
  { beats: 0.25, label: '1/16' },
  { beats: 0.5, label: '1/8' },
  { beats: 0.75, label: 'dotted 1/8' },
  { beats: 1, label: '1/4' },
  { beats: 1.5, label: 'dotted 1/4' },
];

/** Everything the engine needs to sound like the session (used for WAV renders). */
export interface EngineState {
  bpm: number;
  levels: Record<TrackId, number>;
  drive: number;
  patch: SynthPatch;
  chordPatch: SynthPatch;
  leadPatch: SynthPatch;
  acid: AcidParams;
  mix: MixSettings;
  fx: FxSettings;
  sample: SamplerVoice | null;
}

export function midiToHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

/** "a1" → 33, "c#2" → 37, "eb2" → 39. Returns null if the word isn't a note name. */
export function noteToMidi(name: string): number | null {
  const m = /^([a-g])(#|b)?(-?\d)$/.exec(name.toLowerCase());
  if (!m) return null;
  const pc = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1] as 'c'];
  const accidental = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return 12 * (Number(m[3]) + 1) + pc + accidental;
}

// --- Tabla ------------------------------------------------------------------
// A tabla pair: the dayan (right hand, small, tuned drum) and the bayan (left
// hand, big bass drum). Each spoken syllable (bol) names the strokes played.
// These are synthesized approximations, built from Web Audio parts.

/** Single strokes: dayan open ring, dayan soft ring, dayan closed, bayan open, bayan closed. */
export type Stroke = 'na' | 'tin' | 'ti' | 'ge' | 'ke';

export const BOL_STROKES: Record<string, Stroke[]> = {
  // dayan alone
  na: ['na'],
  ta: ['na'],
  tin: ['tin'],
  tun: ['tin'],
  ti: ['ti'],
  te: ['ti'],
  ra: ['ti'],
  re: ['ti'],
  tit: ['ti'],
  // bayan alone
  ge: ['ge'],
  ghe: ['ge'],
  ga: ['ge'],
  ke: ['ke'],
  ka: ['ke'],
  ki: ['ke'],
  kat: ['ke'],
  // both hands together
  dha: ['na', 'ge'],
  dhin: ['tin', 'ge'],
  dhi: ['ti', 'ge'],
};

export const BOLS = Object.keys(BOL_STROKES);

/** Dayan tuning: D4. Real players tune it to the song's key. */
const DAYAN_HZ = 293.66;

// --- Rust DSP loading -------------------------------------------------------
// The .wasm is built from engine/ by `npm run build:dsp` and served from public/wasm/.
// The worklet file is bundled by Vite; `?worker&url` gives its URL for addModule().
import driveWorkletUrl from './worklets/drive.worklet.ts?worker&url';
import acidWorkletUrl from './worklets/acid.worklet.ts?worker&url';
import { ACID_GATE, DEFAULT_ACID, type AcidParams } from './acid';
import { sliceRange, sliceWord, type SamplerVoice } from './sampler';
import {
  DEFAULT_CHORD_PATCH,
  DEFAULT_LEAD_PATCH,
  DEFAULT_PATCH,
  RELEASE_TAU,
  TAU,
  VOICE_LEVEL,
  envelopeHeld,
  filterPeak,
  resonanceToQ,
  type SynthPatch,
} from './synth';

/** A sounding synth note, kept so it can be released later (held keys). */
export interface Voice {
  readonly start: number;
  readonly patch: SynthPatch;
  readonly level: number;
  readonly amp: GainNode;
  readonly oscs: OscillatorNode[];
  released: boolean;
}

let wasmBytes: Promise<ArrayBuffer> | null = null;

function loadWasmBytes(): Promise<ArrayBuffer> {
  wasmBytes ??= fetch(`${import.meta.env.BASE_URL}wasm/taal_dsp.wasm`).then((r) => {
    if (!r.ok) throw new Error(`taal_dsp.wasm: HTTP ${r.status}`);
    return r.arrayBuffer();
  });
  return wasmBytes;
}

/** The Rust nodes for a context: master Drive and the acid voice. null where the Rust DSP can't load. */
async function createRustNodes(ctx: BaseAudioContext): Promise<{ drive: AudioWorkletNode | null; acid: AudioWorkletNode | null }> {
  try {
    const [bytes] = await Promise.all([
      loadWasmBytes(),
      ctx.audioWorklet.addModule(driveWorkletUrl),
      ctx.audioWorklet.addModule(acidWorkletUrl),
    ]);
    const drive = new AudioWorkletNode(ctx, 'taal-drive', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      processorOptions: { wasmBytes: bytes },
    });
    const acid = new AudioWorkletNode(ctx, 'taal-acid', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: { wasmBytes: bytes },
    });
    return { drive, acid };
  } catch (err) {
    console.warn('TaalLab: Rust DSP unavailable, running without Drive and the Acid Box.', err);
    return { drive: null, acid: null };
  }
}

export class AudioEngine {
  readonly ctx: BaseAudioContext;
  /** True when the Rust/WebAssembly Drive loaded and is in the signal chain. */
  readonly rustReady: boolean;
  private readonly master: GainNode;
  private readonly drive: AudioWorkletNode | null;
  private readonly trackGains: Record<TrackId, GainNode>;
  /** After each fader: left/right placement, then the effect sends. */
  private readonly panners: Record<TrackId, StereoPannerNode>;
  private readonly reverbSends: Record<TrackId, GainNode>;
  private readonly delaySends: Record<TrackId, GainNode>;
  private readonly previews = new Map<TrackId, GainNode>();
  private readonly reverb: ConvolverNode;
  private reverbSize = 0;
  private readonly delayL: DelayNode;
  private readonly delayR: DelayNode;
  private readonly delayFeedback: GainNode;
  private fx: FxSettings = { ...DEFAULT_FX };
  private bpm = 124;
  private chordPatch: SynthPatch = { ...DEFAULT_CHORD_PATCH };
  private leadPatch: SynthPatch = { ...DEFAULT_LEAD_PATCH };
  private sampleVoice: SamplerVoice | null = null;
  /** The sampler hit still sounding, for Choke. */
  private lastHit: { amp: GainNode; src: AudioBufferSourceNode; end: number } | null = null;
  private readonly noise: AudioBuffer;
  /** The bass synth's current settings (read when each note is booked). */
  private patch: SynthPatch = { ...DEFAULT_PATCH };
  /** Taps the bass track so the UI can draw its waveform and spectrum. */
  readonly bassAnalyser: AnalyserNode;
  /** The Rust acid voice (one voice, always running), or null if Rust didn't load. */
  private readonly acid: AudioWorkletNode | null;
  /** Taps the acid track for the Acid Box's scope. */
  readonly acidAnalyser: AnalyserNode;
  /** Keys held on the keyboard while it plays the acid voice (last one wins). */
  private acidKeys: number[] = [];
  /** Output for notes you play by hand or in the ear challenge: skips the bass track's mute/volume. */
  readonly previewBus: GainNode;

  /**
   * Build an engine on a context: a live AudioContext for playing, or an
   * OfflineAudioContext for rendering a WAV.
   */
  static async create(ctx: BaseAudioContext): Promise<AudioEngine> {
    const { drive, acid } = await createRustNodes(ctx);
    return new AudioEngine(ctx, drive, acid);
  }

  private constructor(ctx: BaseAudioContext, drive: AudioWorkletNode | null, acid: AudioWorkletNode | null) {
    this.ctx = ctx;
    this.drive = drive;
    this.acid = acid;
    this.rustReady = drive !== null;

    // Master bus: volume → Rust Drive → compressor (glues the mix) → limiter (safety net) → speakers.
    const comp = new DynamicsCompressorNode(this.ctx, { threshold: -10, ratio: 4, attack: 0.003, release: 0.15 });
    // A limiter is a very fast, very strong compressor: anything louder than its
    // ceiling is turned down instantly, so loud moments (kick + tabla boom +
    // bass on the same beat) can't clip. The trim before it keeps headroom,
    // because the browser's compressor adds a little make-up gain.
    const trim = new GainNode(this.ctx, { gain: 0.85 });
    const limiter = new DynamicsCompressorNode(this.ctx, { threshold: -3, knee: 0, ratio: 20, attack: 0.001, release: 0.1 });
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.8;
    if (drive) this.master.connect(drive).connect(comp);
    else this.master.connect(comp);
    comp.connect(trim).connect(limiter).connect(this.ctx.destination);

    // Shared effects, fed by each track's send knobs ("aux sends", as on a
    // mixing desk): one reverb and one delay for the whole mix, so everything
    // sounds like it's in the same room.
    //
    // Reverb: a ConvolverNode plays the mix through an "impulse response", the
    // recording of a room's echo after a single click. Ours is made up (decaying
    // noise, see makeImpulse). A high-pass first keeps lows out of the reverb:
    // reverb on the kick and bass turns the low end to mud.
    const reverbIn = new GainNode(this.ctx, { gain: 1 });
    const reverbHp = new BiquadFilterNode(this.ctx, { type: 'highpass', frequency: 250 });
    this.reverb = new ConvolverNode(this.ctx);
    reverbIn.connect(reverbHp).connect(this.reverb).connect(new GainNode(this.ctx, { gain: 1 })).connect(this.master);

    // Delay: ping-pong echoes (left, then right, then left…). Each echo goes
    // through a low-pass so repeats get darker, like tape echo, and through the
    // feedback gain so they get quieter.
    const delayIn = new GainNode(this.ctx, { gain: 1, channelCount: 1, channelCountMode: 'explicit' });
    this.delayL = new DelayNode(this.ctx, { maxDelayTime: 3, delayTime: 0.36 });
    this.delayR = new DelayNode(this.ctx, { maxDelayTime: 3, delayTime: 0.36 });
    const tone = new BiquadFilterNode(this.ctx, { type: 'lowpass', frequency: 3500 });
    this.delayFeedback = new GainNode(this.ctx, { gain: 0.4 });
    const merger = new ChannelMergerNode(this.ctx, { numberOfInputs: 2 });
    delayIn.connect(new BiquadFilterNode(this.ctx, { type: 'highpass', frequency: 200 })).connect(this.delayL);
    this.delayL.connect(this.delayR);
    this.delayR.connect(tone).connect(this.delayFeedback).connect(this.delayL);
    this.delayL.connect(merger, 0, 0);
    this.delayR.connect(merger, 0, 1);
    merger.connect(new GainNode(this.ctx, { gain: 0.6 })).connect(this.master);

    // One volume (gain) node per track → pan → master, plus the two sends.
    this.trackGains = {} as Record<TrackId, GainNode>;
    this.panners = {} as Record<TrackId, StereoPannerNode>;
    this.reverbSends = {} as Record<TrackId, GainNode>;
    this.delaySends = {} as Record<TrackId, GainNode>;
    for (const id of TRACK_IDS) {
      // Each track is mono until the panner places it. A centred panner splits a
      // mono sound into both speakers at 71% each (equal power: it sounds as loud
      // wherever you pan it), so a fixed √2 after it keeps "centre" at full level.
      const g = new GainNode(this.ctx, { gain: 1, channelCount: 1, channelCountMode: 'explicit' });
      const pan = new StereoPannerNode(this.ctx, { pan: 0 });
      const makeup = new GainNode(this.ctx, { gain: Math.SQRT2 });
      g.connect(pan).connect(makeup).connect(this.master);
      const rs = new GainNode(this.ctx, { gain: 0 });
      const ds = new GainNode(this.ctx, { gain: 0 });
      makeup.connect(rs).connect(reverbIn);
      makeup.connect(ds).connect(delayIn);
      this.trackGains[id] = g;
      this.panners[id] = pan;
      this.reverbSends[id] = rs;
      this.delaySends[id] = ds;
    }
    // The analyser passes audio straight through; it only lets the UI look at it.
    this.bassAnalyser = new AnalyserNode(this.ctx, { fftSize: 4096, smoothingTimeConstant: 0.6 });
    this.trackGains.bass.disconnect();
    this.trackGains.bass.connect(this.bassAnalyser).connect(this.panners.bass);
    this.previewBus = new GainNode(this.ctx, { gain: 0.9 });
    this.previewBus.connect(this.bassAnalyser);

    this.acidAnalyser = new AnalyserNode(this.ctx, { fftSize: 4096, smoothingTimeConstant: 0.6 });
    this.trackGains.acid.disconnect();
    this.trackGains.acid.connect(this.acidAnalyser).connect(this.panners.acid);
    this.acid?.connect(this.trackGains.acid);
    this.setFx(DEFAULT_FX, this.bpm);
    this.setAcid(DEFAULT_ACID, true);

    // One second of white noise, generated once up front (not real-time DSP).
    // Hats and claps are made by filtering this noise.
    const len = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }

  /** Set everything at once (offline renders: no smoothing needed). */
  applyState(s: EngineState): void {
    for (const id of TRACK_IDS) {
      this.setTrackLevel(id, s.levels[id], true);
      this.setTrackMix(id, s.mix.pan[id], s.mix.reverb[id], s.mix.delay[id], true);
    }
    this.setDrive(s.drive);
    this.setPatch(s.patch);
    this.setChordPatch(s.chordPatch);
    this.setLeadPatch(s.leadPatch);
    this.setAcid(s.acid, true);
    this.setFx(s.fx, s.bpm);
    this.setSample(s.sample);
  }

  /** A track's pan and effect sends. */
  setTrackMix(id: TrackId, pan: number, reverb: number, delay: number, immediate = false): void {
    const set = (p: AudioParam, v: number) => (immediate ? p.setValueAtTime(v, 0) : p.setTargetAtTime(v, this.ctx.currentTime, 0.02));
    set(this.panners[id].pan, pan);
    set(this.reverbSends[id].gain, reverb);
    set(this.delaySends[id].gain, delay);
  }

  /** Reverb size and the delay (its time follows the tempo). */
  setFx(fx: FxSettings, bpm: number): void {
    this.fx = { ...fx };
    this.bpm = bpm;
    if (Math.abs(fx.reverbSize - this.reverbSize) > 0.04) {
      this.reverbSize = fx.reverbSize;
      this.reverb.buffer = makeImpulse(this.ctx, fx.reverbSize);
    }
    const time = Math.min(3, (60 / bpm) * fx.delayBeats);
    const t = this.ctx.currentTime;
    // Changing a delay's time while it plays bends the pitch of the echoes
    // (that's the "tape" effect); a short glide keeps it smooth.
    this.delayL.delayTime.setTargetAtTime(time, t, 0.03);
    this.delayR.delayTime.setTargetAtTime(time, t, 0.03);
    this.delayFeedback.gain.setTargetAtTime(Math.min(0.9, fx.delayFeedback), t, 0.02);
    if (t === 0) {
      this.delayL.delayTime.value = time;
      this.delayR.delayTime.value = time;
      this.delayFeedback.gain.value = Math.min(0.9, fx.delayFeedback);
    }
  }

  /**
   * An output for notes you play by hand: after a track's fader (so mute and
   * volume don't silence it) but before its pan and sends (so it sounds placed
   * in the mix with its reverb, like the track will).
   */
  previewOut(id: TrackId): GainNode {
    let g = this.previews.get(id);
    if (!g) {
      g = new GainNode(this.ctx, { gain: 0.9 });
      g.connect(this.panners[id]);
      this.previews.set(id, g);
    }
    return g;
  }

  /** Drive amount 0..1 (Rust smooths it per sample, so changes never click). */
  setDrive(amount: number): void {
    this.drive?.parameters.get('amount')?.setValueAtTime(amount, this.ctx.currentTime);
  }

  /** Smoothly set a track's volume (0..1); also used for mute/solo. */
  setTrackLevel(id: TrackId, level: number, immediate = false): void {
    const gain = this.trackGains[id].gain;
    if (immediate) gain.setValueAtTime(level, this.ctx.currentTime);
    else gain.setTargetAtTime(level, this.ctx.currentTime, 0.015);
  }

  // Rule for every voice below: each automated parameter gets its starting value
  // in the node's constructor (e.g. `frequency: 150`), not only via
  // setValueAtTime(). Otherwise Chrome uses the parameter's default (440 Hz for
  // an oscillator, gain 1, 350 Hz cutoff) for part of the 128-sample block the
  // note starts in. Every note would then start at a different phase, with a tiny
  // blip or click, and bars wouldn't sound identical (found while testing seamless
  // WAV loops).

  /** Kick: a sine wave whose pitch drops fast (150 → 45 Hz) while its volume fades. */
  kick(t: number): void {
    const osc = new OscillatorNode(this.ctx, { type: 'sine', frequency: 150 });
    osc.frequency.setValueAtTime(150, t);
    osc.frequency.exponentialRampToValueAtTime(45, t + 0.12);

    const amp = new GainNode(this.ctx, { gain: 0.0001 });
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(1, t + 0.004);
    amp.gain.exponentialRampToValueAtTime(0.001, t + 0.45);

    osc.connect(amp).connect(this.trackGains.kick);
    osc.start(t);
    osc.stop(t + 0.5);
  }

  /** Clap: noise through a band-pass filter, in three quick bursts (several hands). */
  clap(t: number): void {
    const src = this.noiseSource();
    const bp = new BiquadFilterNode(this.ctx, { type: 'bandpass', frequency: 1200, Q: 0.9 });

    const amp = new GainNode(this.ctx, { gain: 0.0001 });
    amp.gain.setValueAtTime(0.0001, t);
    for (const offset of [0, 0.012, 0.024]) {
      amp.gain.setValueAtTime(0.9, t + offset);
      amp.gain.exponentialRampToValueAtTime(0.15, t + offset + 0.01);
    }
    amp.gain.setValueAtTime(0.7, t + 0.036);
    amp.gain.exponentialRampToValueAtTime(0.001, t + 0.25);

    src.connect(bp).connect(amp).connect(this.trackGains.clap);
    src.start(t);
    src.stop(t + 0.3);
  }

  /** Hi-hat: noise with the lows removed (high-pass) and a short fade. Open = longer fade. */
  hat(t: number, open: boolean): void {
    const decay = open ? 0.32 : 0.05;
    const src = this.noiseSource();
    const hp = new BiquadFilterNode(this.ctx, { type: 'highpass', frequency: 7500 });

    const level = open ? 0.35 : 0.45;
    const amp = new GainNode(this.ctx, { gain: level });
    amp.gain.setValueAtTime(level, t);
    amp.gain.exponentialRampToValueAtTime(0.001, t + decay);

    src.connect(hp).connect(amp).connect(this.trackGains[open ? 'openhat' : 'hat']);
    src.start(t);
    src.stop(t + decay + 0.05);
  }

  /** Change the bass synth's sound. Notes already booked keep the old settings. */
  setPatch(patch: SynthPatch): void {
    this.patch = { ...patch };
  }

  setChordPatch(patch: SynthPatch): void {
    this.chordPatch = { ...patch };
  }

  setLeadPatch(patch: SynthPatch): void {
    this.leadPatch = { ...patch };
  }

  /** Bass note from the sequencer: the synth plays for `stepLength` × gate, then releases. */
  bass(t: number, midi: number, stepLength: number, patch: SynthPatch = this.patch, out?: AudioNode): void {
    const voice = this.noteOn(t, midi, patch, out);
    this.noteOff(voice, t + Math.max(0.01, stepLength * patch.gate));
  }

  /**
   * A chord: one synth voice per note, all started together. Each voice is
   * turned down so a 4-note chord isn't 4 times as loud as one note (the sum
   * of unrelated notes grows like the square root of their count).
   */
  chord(t: number, notes: number[], stepLength: number, patch: SynthPatch = this.chordPatch, out: AudioNode = this.trackGains.chords): void {
    const scale = 0.75 / Math.sqrt(Math.max(1, notes.length));
    for (const midi of notes) {
      const v = this.noteOn(t, midi, patch, out, scale);
      this.noteOff(v, t + Math.max(0.01, stepLength * patch.gate));
    }
  }

  /** A lead (melody) note. */
  lead(t: number, midi: number, stepLength: number, patch: SynthPatch = this.leadPatch, out: AudioNode = this.trackGains.lead): void {
    this.bass(t, midi, stepLength, patch, out);
  }

  /**
   * Start a synth note at time `t` (it holds until noteOff).
   *   oscillator (+ sub sine one octave down) → low-pass filter → amp
   * The filter starts open (cutoff raised by the envelope amount) and closes to
   * the cutoff; the amp follows attack → decay → sustain.
   */
  noteOn(t: number, midi: number, patch: SynthPatch = this.patch, out: AudioNode = this.trackGains.bass, levelScale = 1): Voice {
    const p = { ...patch };
    const hz = midiToHz(midi);
    const level = (VOICE_LEVEL * levelScale) / (1 + p.sub * 0.5);

    const oscs: OscillatorNode[] = [];
    const mix = new GainNode(this.ctx, { gain: 1 });
    if (p.detune && p.detune > 0) {
      // Two copies, one sharp and one flat: they beat against each other (a slow wobble = width).
      const half = new GainNode(this.ctx, { gain: 0.6 });
      half.connect(mix);
      for (const cents of [-p.detune, p.detune]) {
        const o = new OscillatorNode(this.ctx, { type: p.wave, frequency: hz, detune: cents });
        o.connect(half);
        oscs.push(o);
      }
    } else {
      const osc = new OscillatorNode(this.ctx, { type: p.wave, frequency: hz });
      osc.connect(mix);
      oscs.push(osc);
    }
    if (p.sub > 0) {
      const sub = new OscillatorNode(this.ctx, { type: 'sine', frequency: hz / 2 });
      sub.connect(new GainNode(this.ctx, { gain: p.sub })).connect(mix);
      oscs.push(sub);
    }

    // Filter envelope: jump to the peak, then glide down to the cutoff.
    const peak = filterPeak(p);
    const lp = new BiquadFilterNode(this.ctx, { type: 'lowpass', frequency: peak, Q: resonanceToQ(p.resonance) });
    lp.frequency.setValueAtTime(peak, t);
    lp.frequency.setTargetAtTime(p.cutoff, t, p.envDecay * TAU);
    // The glide never quite arrives, and a moving filter is recalculated every
    // sample. Snap it to the cutoff once it's 99.75% there (6 time constants):
    // inaudible, and the filter goes back to cheap fixed settings.
    if (p.envAmount > 0) lp.frequency.setValueAtTime(p.cutoff, t + 6 * p.envDecay * TAU);

    // Amp envelope: attack (rise to full), decay (fall to sustain), hold at sustain.
    const amp = new GainNode(this.ctx, { gain: 0 });
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(level, t + p.attack);
    amp.gain.setTargetAtTime(p.sustain * level, t + p.attack, p.decay * TAU);

    mix.connect(lp).connect(amp).connect(out);
    for (const o of oscs) o.start(t);
    return { start: t, patch: p, level, amp, oscs, released: false };
  }

  /** Release a note at time `t`: fade from wherever the envelope is to silence over `release` seconds. */
  noteOff(v: Voice, t: number): void {
    if (v.released) return;
    v.released = true;
    const p = v.patch;
    const at = Math.max(t, v.start);
    // Where the envelope will be at `at`, worked out exactly, so the fade starts there (no click).
    const value = envelopeHeld(at - v.start, p) * v.level;
    const g = v.amp.gain;
    g.cancelScheduledValues(at);
    if (at - v.start < p.attack) g.linearRampToValueAtTime(value, at); // still rising: finish the ramp there
    else g.setValueAtTime(value, at);
    g.setTargetAtTime(0, at, p.release * RELEASE_TAU);
    for (const o of v.oscs) o.stop(at + p.release + 0.05);
  }

  // --- Acid voice (Rust) ------------------------------------------------------

  /** Turn the Acid Box knobs. `immediate` for offline renders (no smoothing needed). */
  setAcid(p: AcidParams, immediate = false): void {
    if (!this.acid) return;
    const t = immediate ? 0 : this.ctx.currentTime;
    const set = (name: string, v: number) => this.acid!.parameters.get(name)!.setValueAtTime(v, t);
    set('cutoff', p.cutoff);
    set('resonance', p.resonance);
    set('envMod', p.envMod);
    set('decay', p.decay);
    set('accentAmount', p.accent);
    set('square', p.square ? 1 : 0);
    set('dist', p.dist);
  }

  /**
   * One sequencer step on the acid voice, from `t` to `end` (end of its step).
   * Normal notes hold the gate for about half the step. A slide note holds it
   * to the end of the step: if the next note starts right there, the gate never
   * drops, so the voice glides into it instead of starting a new note.
   */
  acidNote(t: number, end: number, midi: number, accent: boolean, slide: boolean): void {
    if (!this.acid) return;
    const p = this.acid.parameters;
    p.get('pitch')!.setValueAtTime(midi, t);
    p.get('accent')!.setValueAtTime(accent ? 1 : 0, t);
    p.get('gate')!.setValueAtTime(1, t);
    p.get('gate')!.setValueAtTime(0, slide ? end : t + (end - t) * ACID_GATE);
  }

  /** Keyboard: press a key on the acid voice. Holding one key while pressing another slides. */
  acidKeyDown(midi: number, accent: boolean): void {
    if (!this.acid) return;
    const t = this.ctx.currentTime;
    this.acidKeys = [...this.acidKeys.filter((k) => k !== midi), midi];
    const p = this.acid.parameters;
    p.get('pitch')!.setValueAtTime(midi, t);
    p.get('accent')!.setValueAtTime(accent ? 1 : 0, t);
    p.get('gate')!.setValueAtTime(1, t);
  }

  acidKeyUp(midi: number): void {
    if (!this.acid || !this.acidKeys.includes(midi)) return;
    const t = this.ctx.currentTime;
    this.acidKeys = this.acidKeys.filter((k) => k !== midi);
    const p = this.acid.parameters;
    const still = this.acidKeys.at(-1);
    if (still !== undefined) p.get('pitch')!.setValueAtTime(still, t); // slide back to the key still held
    else p.get('gate')!.setValueAtTime(0, t);
  }

  /** Stop the acid voice now and forget notes booked for later (used by Stop). */
  acidAllOff(): void {
    if (!this.acid) return;
    const t = this.ctx.currentTime;
    this.acidKeys = [];
    for (const name of ['pitch', 'gate', 'accent']) this.acid.parameters.get(name)!.cancelScheduledValues(t);
    this.acid.parameters.get('gate')!.setValueAtTime(0, t);
  }

  get acidReady(): boolean {
    return this.acid !== null;
  }

  // --- Sampler ------------------------------------------------------------------

  /** The sample the vox track plays (null = none loaded). */
  setSample(v: SamplerVoice | null): void {
    this.sampleVoice = v;
  }

  /**
   * Play a slice of the sample (one-shot: the whole slice plays, whatever the
   * step length). `word` is s1, s2… or x for the whole sample.
   */
  sample(t: number, word: string, out: AudioNode = this.trackGains.vox, voice: SamplerVoice | null = this.sampleVoice): void {
    const v = voice;
    if (!v) return;
    const which = sliceWord(word);
    if (which === null) return;
    const s = v.settings;
    const [a, b] = sliceRange(v.slices, v.buffer.duration, which);
    const rate = 2 ** (s.pitch / 12);
    // Backwards: the same slice, read from the reversed copy (its time runs from the end).
    const offset = s.reverse ? v.buffer.duration - b : a;
    const length = b - a;
    const playTime = length / rate;
    const FADE = 0.004; // tiny fades in and out: cutting audio mid-wave clicks

    if (s.choke && this.lastHit && this.lastHit.end > t && out === this.trackGains.vox) {
      const last = this.lastHit;
      const g = last.amp.gain;
      if (typeof g.cancelAndHoldAtTime === 'function') g.cancelAndHoldAtTime(t);
      else {
        g.cancelScheduledValues(t);
        g.setValueAtTime(s.gain, t);
      }
      g.linearRampToValueAtTime(0, t + FADE);
      last.src.stop(t + FADE + 0.005);
    }

    const src = new AudioBufferSourceNode(this.ctx, { buffer: s.reverse ? v.reversed : v.buffer, playbackRate: rate });
    const amp = new GainNode(this.ctx, { gain: 0 });
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(s.gain, t + FADE);
    amp.gain.setValueAtTime(s.gain, t + Math.max(FADE, playTime - FADE));
    amp.gain.linearRampToValueAtTime(0, t + Math.max(2 * FADE, playTime));
    src.connect(amp).connect(out);
    src.start(t, offset, length);
    src.stop(t + playTime + 0.01);
    if (out === this.trackGains.vox) this.lastHit = { amp, src, end: t + playTime };
  }

  /** Tabla: play every stroke a bol names (e.g. dha = na + ge, both hands at once). */
  tabla(t: number, bol: string): void {
    for (const stroke of BOL_STROKES[bol] ?? []) this.tablaStroke(t, stroke);
  }

  private tablaStroke(t: number, stroke: Stroke): void {
    const out = this.trackGains.tabla;
    switch (stroke) {
      case 'na':
        // Open ring on the rim. The black spot (syahi) on the dayan makes its
        // overtones harmonic (1x, 2x, 3x...), which is why tabla sounds pitched.
        this.partial(t, DAYAN_HZ, 0.35, 0.35, out);
        this.partial(t, DAYAN_HZ * 2, 0.2, 0.22, out);
        this.partial(t, DAYAN_HZ * 3, 0.12, 0.14, out);
        this.partial(t, DAYAN_HZ * 4, 0.06, 0.08, out);
        this.noiseHit(t, 'bandpass', 4000, 1, 0.25, 0.012, out);
        break;
      case 'tin':
        // Softer, longer ring, mostly the fundamental.
        this.partial(t, DAYAN_HZ, 0.35, 0.6, out);
        this.partial(t, DAYAN_HZ * 2, 0.08, 0.3, out);
        break;
      case 'ti':
        // Closed stroke: the hand stays on the skin, so it's a short dry slap.
        this.noiseHit(t, 'bandpass', 2500, 1.5, 0.45, 0.035, out);
        this.partial(t, DAYAN_HZ, 0.12, 0.04, out);
        break;
      case 'ge': {
        // Open bayan: a deep boom whose pitch rises as the wrist presses the skin.
        const osc = new OscillatorNode(this.ctx, { type: 'sine', frequency: 95 });
        osc.frequency.setValueAtTime(95, t);
        osc.frequency.exponentialRampToValueAtTime(125, t + 0.2);
        const amp = new GainNode(this.ctx, { gain: 0.0001 });
        amp.gain.setValueAtTime(0.0001, t);
        amp.gain.exponentialRampToValueAtTime(0.8, t + 0.005);
        amp.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
        osc.connect(amp).connect(out);
        osc.start(t);
        osc.stop(t + 0.75);
        break;
      }
      case 'ke':
        // Closed bayan: a flat-hand thud.
        this.noiseHit(t, 'lowpass', 400, 0.7, 0.7, 0.05, out);
        this.partial(t, 85, 0.4, 0.06, out);
        break;
    }
  }

  /** One sine partial with a fast attack and an exponential fade. */
  private partial(t: number, hz: number, level: number, decay: number, out: AudioNode): void {
    const osc = new OscillatorNode(this.ctx, { type: 'sine', frequency: hz });
    const amp = new GainNode(this.ctx, { gain: 0.0001 });
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(level, t + 0.002);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    osc.connect(amp).connect(out);
    osc.start(t);
    osc.stop(t + decay + 0.05);
  }

  /** A short filtered noise burst (slaps, clicks, thuds). */
  private noiseHit(t: number, type: BiquadFilterType, hz: number, q: number, level: number, decay: number, out: AudioNode): void {
    const src = this.noiseSource();
    const filter = new BiquadFilterNode(this.ctx, { type, frequency: hz, Q: q });
    const amp = new GainNode(this.ctx, { gain: level });
    amp.gain.setValueAtTime(level, t);
    amp.gain.exponentialRampToValueAtTime(0.001, t + decay);
    src.connect(filter).connect(amp).connect(out);
    src.start(t);
    src.stop(t + decay + 0.05);
  }

  private noiseSource(): AudioBufferSourceNode {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    return src;
  }
}

/** A small seeded random generator, so every render of a reverb is identical. */
function mulberry32(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A made-up room echo ("impulse response"): stereo noise that fades out over
 * `seconds` (−60 dB at the end, the usual definition of reverb time), with the
 * highs fading faster than the lows, as in a real room where air and soft
 * surfaces absorb high frequencies first. Computed once, not in real time.
 */
export function makeImpulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.max(1, Math.round(rate * seconds));
  const ir = ctx.createBuffer(2, len, rate);
  const predelay = Math.round(rate * 0.012);
  for (let c = 0; c < 2; c++) {
    const rnd = mulberry32(1234 + c);
    const d = ir.getChannelData(c);
    let lp = 0;
    for (let i = predelay; i < len; i++) {
      const x = (i - predelay) / (len - predelay);
      const env = Math.exp(-6.9 * x);
      // The low-pass gets darker over time: from bright (0.9) to dull (0.15).
      const k = 0.9 - 0.75 * x;
      lp += k * (rnd() * 2 - 1 - lp);
      d[i] = lp * env;
    }
  }
  return ir;
}
