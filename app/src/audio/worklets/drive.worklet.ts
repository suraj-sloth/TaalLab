// AudioWorklet that runs the Rust Drive (engine/src/drive.rs) on the audio thread.
//
// This file runs in the AudioWorkletGlobalScope, not the page. It only copies
// samples in and out of WebAssembly memory. All the sound math happens in Rust.
// Nothing here allocates while audio runs, so there are no garbage-collector clicks.

// The audio-thread globals aren't in TypeScript's DOM types, so declare the parts we use.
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

interface DspExports {
  memory: WebAssembly.Memory;
  buffer_ptr(): number;
  drive_process(channel: number, len: number, amount: number): void;
}

const BLOCK = 128;

class DriveProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors(): AudioParamDescriptor[] {
    return [{ name: 'amount', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' }];
  }

  private readonly dsp: DspExports;
  private view: Float32Array;

  constructor(options: AudioWorkletNodeOptions) {
    super(options);
    // The page fetched the .wasm bytes and passed them in; compiling here is fast (~2 KB).
    const bytes = options.processorOptions.wasmBytes as ArrayBuffer;
    const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes), {});
    this.dsp = instance.exports as unknown as DspExports;
    this.view = new Float32Array(this.dsp.memory.buffer, this.dsp.buffer_ptr(), BLOCK);
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][], parameters: Record<string, Float32Array>): boolean {
    const input = inputs[0];
    const output = outputs[0];
    const amount = parameters.amount[0];
    // If WebAssembly memory ever grew, the old view would be detached: rebuild it (no-op normally).
    if (this.view.byteLength === 0) {
      this.view = new Float32Array(this.dsp.memory.buffer, this.dsp.buffer_ptr(), BLOCK);
    }
    const view = this.view;

    for (let ch = 0; ch < output.length; ch++) {
      const out = output[ch];
      const inp = input[ch] ?? input[0]; // mono input → same signal on both channels
      if (!inp) {
        out.fill(0);
        continue;
      }
      const n = Math.min(inp.length, BLOCK);
      for (let i = 0; i < n; i++) view[i] = inp[i];
      this.dsp.drive_process(ch, n, amount);
      for (let i = 0; i < n; i++) out[i] = view[i];
    }
    return true;
  }
}

registerProcessor('taal-drive', DriveProcessor);
