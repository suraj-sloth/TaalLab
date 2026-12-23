// WAV file encoder: turns rendered audio (streams of numbers between -1 and 1)
// into a standard .wav file that any DAW, DJ software or player can open.
//
// This is offline file encoding, not real-time sound code, so plain TypeScript is fine.
//
// A WAV file = a 44-byte header (format, sample rate, channels...) followed by the
// samples, channels interleaved: L R L R ...

export type BitDepth = 16 | 24 | 32;

/** Anything shaped like an AudioBuffer (lets this be tested outside a browser). */
export interface AudioLike {
  numberOfChannels: number;
  sampleRate: number;
  length: number;
  getChannelData(channel: number): Float32Array;
}

/**
 * Encode audio as WAV.
 * - 16-bit: CD quality, smallest file. Gets a tiny amount of noise (TPDF dither) to hide rounding errors.
 * - 24-bit: studio standard, the best choice for loading into Ableton.
 * - 32-bit float: exact copy of the engine's numbers, can't clip.
 */
export function encodeWav(audio: AudioLike, bitDepth: BitDepth = 24): ArrayBuffer {
  const channels = audio.numberOfChannels;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = channels * bytesPerSample;
  const dataSize = audio.length * blockAlign;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);

  const ascii = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  // RIFF header
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  ascii(8, 'WAVE');
  // "fmt " chunk: how to read the samples
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true); // chunk size
  view.setUint16(20, bitDepth === 32 ? 3 : 1, true); // 1 = integer PCM, 3 = float
  view.setUint16(22, channels, true);
  view.setUint32(24, audio.sampleRate, true);
  view.setUint32(28, audio.sampleRate * blockAlign, true); // bytes per second
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  // "data" chunk: the samples themselves
  ascii(36, 'data');
  view.setUint32(40, dataSize, true);

  const data = Array.from({ length: channels }, (_, c) => audio.getChannelData(c));
  let offset = 44;
  for (let i = 0; i < audio.length; i++) {
    for (let c = 0; c < channels; c++) {
      const s = data[c][i];
      if (bitDepth === 32) {
        view.setFloat32(offset, s, true);
      } else if (bitDepth === 24) {
        const v = Math.round(clamp(s) * 8388607);
        view.setUint8(offset, v & 0xff);
        view.setUint8(offset + 1, (v >> 8) & 0xff);
        view.setUint8(offset + 2, (v >> 16) & 0xff);
      } else {
        const dither = (Math.random() - Math.random()) / 32768;
        view.setInt16(offset, Math.round(clamp(s + dither) * 32767), true);
      }
      offset += bytesPerSample;
    }
  }
  return buf;
}

function clamp(s: number): number {
  return s > 1 ? 1 : s < -1 ? -1 : s;
}
