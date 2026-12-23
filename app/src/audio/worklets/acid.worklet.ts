// AudioWorklet that runs the Rust acid voice (engine/src/acid.rs) on the audio thread.
//
// The sequencer "plays" it like a real TB-303, through three control signals
// automated sample-accurately on AudioParams: pitch (MIDI note), gate (key
// down = 1) and accent (0/1). Using AudioParams instead of messages means the
// timing is exact, both live and when rendering a WAV offline.
//
// This file only copies numbers in and out of WebAssembly memory. The sound
// is made in Rust.

declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: AudioWorkletNodeOptions);
}
interface AudioParamDescriptor {
  name: string;
  defaultValue?: number;
  minValue?: number;
  maxValue?: number;
  automationRate?: 'a-rate' | 'k-rate';
}
declare function registerProcessor(name: string, ctor: new (options: AudioWorkletNodeOptions) => AudioWorkletProcessor): void;
declare const sampleRate: number;

interface AcidExports {
  memory: WebAssembly.Memory;
  buffer_ptr(): number;
  acid_pitch_ptr(): number;
  acid_gate_ptr(): number;
  acid_accent_ptr(): number;
  acid_process(
    len: number,
    sampleRate: number,
    cutoff: number,
    resonance: number,
    envMod: number,
    decay: number,
    accent: number,
    square: number,
    dist: number,
  ): void;
}

const BLOCK = 128;

class AcidProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors(): AudioParamDescriptor[] {
    return [
      // Played by the sequencer, sample-accurate:
      { name: 'pitch', defaultValue: 45, minValue: 0, maxValue: 127, automationRate: 'a-rate' },
      { name: 'gate', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'a-rate' },
      { name: 'accent', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'a-rate' },
      // The knobs (Rust smooths cutoff and resonance per sample):
      { name: 'cutoff', defaultValue: 400, minValue: 20, maxValue: 12000, automationRate: 'k-rate' },
      { name: 'resonance', defaultValue: 0.7, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'envMod', defaultValue: 0.6, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'decay', defaultValue: 0.5, minValue: 0.02, maxValue: 3, automationRate: 'k-rate' },
      { name: 'accentAmount', defaultValue: 0.7, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'square', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'dist', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  private readonly dsp: AcidExports;
  private views!: { out: Float32Array; pitch: Float32Array; gate: Float32Array; accent: Float32Array };

  constructor(options: AudioWorkletNodeOptions) {
    super(options);
    const bytes = options.processorOptions.wasmBytes as ArrayBuffer;
    const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes), {});
    this.dsp = instance.exports as unknown as AcidExports;
    this.makeViews();
  }

  /** Float32 windows onto Rust's buffers (rebuilt only if WebAssembly memory ever grows). */
  private makeViews() {
    const mem = this.dsp.memory.buffer;
    this.views = {
      out: new Float32Array(mem, this.dsp.buffer_ptr(), BLOCK),
      pitch: new Float32Array(mem, this.dsp.acid_pitch_ptr(), BLOCK),
      gate: new Float32Array(mem, this.dsp.acid_gate_ptr(), BLOCK),
      accent: new Float32Array(mem, this.dsp.acid_accent_ptr(), BLOCK),
    };
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][], p: Record<string, Float32Array>): boolean {
    const out = outputs[0][0];
    if (!out) return true;
    if (this.views.out.byteLength === 0) this.makeViews();
    const v = this.views;
    const n = Math.min(out.length, BLOCK);
    // An a-rate parameter that isn't changing in this block arrives as a single value.
    copy(p.pitch, v.pitch, n);
    copy(p.gate, v.gate, n);
    copy(p.accent, v.accent, n);
    this.dsp.acid_process(
      n,
      sampleRate,
      p.cutoff[0],
      p.resonance[0],
      p.envMod[0],
      p.decay[0],
      p.accentAmount[0],
      p.square[0] > 0.5 ? 1 : 0,
      p.dist[0],
    );
    for (let i = 0; i < n; i++) out[i] = v.out[i];
    for (let ch = 1; ch < outputs[0].length; ch++) outputs[0][ch].set(out);
    return true;
  }
}

function copy(src: Float32Array, dst: Float32Array, n: number) {
  if (src.length === 1) dst.fill(src[0], 0, n);
  else for (let i = 0; i < n; i++) dst[i] = src[i];
}

registerProcessor('taal-acid', AcidProcessor);
