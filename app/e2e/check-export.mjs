// End-to-end WAV export checks against `vite preview`.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:4173/';
const browser = await chromium.launch();
const page = await browser.newPage({ acceptDownloads: true });
const errors = [];
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && errors.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

let ok = true;
const check = (c, m) => {
  console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`);
  if (!c) ok = false;
};

function readWav(file) {
  const b = readFileSync(file);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const format = v.getUint16(20, true), channels = v.getUint16(22, true), sr = v.getUint32(24, true), bits = v.getUint16(34, true);
  const bps = bits / 8, frames = v.getUint32(40, true) / (channels * bps);
  const data = Array.from({ length: channels }, () => new Float32Array(frames));
  for (let i = 0; i < frames; i++)
    for (let c = 0; c < channels; c++) {
      const o = 44 + (i * channels + c) * bps;
      if (bits === 32) data[c][i] = v.getFloat32(o, true);
      else if (bits === 16) data[c][i] = v.getInt16(o, true) / 32767;
      else {
        let x = v.getUint8(o) | (v.getUint8(o + 1) << 8) | (v.getUint8(o + 2) << 16);
        if (x & 0x800000) x -= 0x1000000;
        data[c][i] = x / 8388607;
      }
    }
  return { format, channels, sr, bits, frames, data };
}
const rms = (a) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
const peak = (a) => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);

async function exportWav(bars, bits) {
  await page.locator('.export select').nth(0).selectOption(String(bars));
  await page.locator('.export select').nth(1).selectOption(String(bits));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.export button.go').click()]);
  await page.waitForSelector('.export .status');
  return { name: dl.suggestedFilename(), wav: readWav(await dl.path()), status: await page.locator('.export .status').textContent() };
}

await page.goto(BASE);

// 1. A normal export: UKG preset, 4 bars, 24-bit.
await page.getByRole('button', { name: 'UK Garage (2-step)' }).click();
const ukg = await exportWav(4, 24);
const barSec = (60 / 132) * 4;
check(ukg.name === 'taallab-ukg-132bpm-4bars.wav', `file name (${ukg.name})`);
check(ukg.wav.format === 1 && ukg.wav.bits === 24 && ukg.wav.channels === 2 && ukg.wav.sr === 44100, '24-bit stereo 44.1 kHz PCM');
check(ukg.wav.frames === Math.round(4 * barSec * 44100), `exact 4-bar length (${ukg.wav.frames} frames = ${(ukg.wav.frames / 44100).toFixed(3)} s)`);
check(rms(ukg.wav.data[0]) > 0.02 && peak(ukg.wav.data[0]) <= 1, `has sound, no clipping (rms ${rms(ukg.wav.data[0]).toFixed(3)}, peak ${peak(ukg.wav.data[0]).toFixed(3)})`);
console.log(`      status: ${ukg.status}`);

// 2. Seamless loop: with only deterministic voices (kick + bass), a 1-bar loop
//    must equal each bar of a 2-bar render, i.e. looping it = continuous playback.
//    Noise-based voices (hats, clap) use random noise, so they're muted here.
await page.getByRole('button', { name: 'Techno', exact: true }).click();
const rows = page.locator('.grid .row:not(.header)');
for (const i of [1, 2, 3]) await rows.nth(i).getByTitle('Mute').click();
await page.locator('.transport input[type=range]').nth(2).fill('0.6'); // Drive 60%
const one = (await exportWav(1, 32)).wav;
const two = (await exportWav(2, 32)).wav;
const n = one.frames;
// A bar is a fractional number of samples (e.g. 81415.38), so bar 2 of the 2-bar
// render starts a fraction of a sample later. Compare by error energy, not max sample.
let d1 = 0;
const diff2 = new Float32Array(n);
for (let i = 0; i < n; i++) {
  d1 = Math.max(d1, Math.abs(one.data[0][i] - two.data[0][i]));
  diff2[i] = one.data[0][i] - two.data[0][i + n];
}
const rel2 = rms(diff2) / rms(one.data[0]);
check(Math.abs(two.frames - 2 * n) <= 1, `2-bar export is twice the 1-bar length (${two.frames} vs ${n})`);
check(d1 < 1e-3, `1-bar loop matches bar 1 of continuous playback exactly (max diff ${d1.toExponential(1)})`);
check(rel2 < 0.05, `1-bar loop matches bar 2 of continuous playback (difference ${(rel2 * 100).toFixed(2)}% of signal, from a ${((two.frames / 2) % 1 || 0.38).toFixed(2)}-sample offset)`);
// Loop seam: the jump from the last sample back to the first should be no bigger than ordinary sample-to-sample steps.
const seam = Math.abs(one.data[0][n - 1] - one.data[0][0]);
let maxStep = 0;
for (let i = 1; i < n; i++) maxStep = Math.max(maxStep, Math.abs(one.data[0][i] - one.data[0][i - 1]));
check(seam <= maxStep, `no click at the loop point (seam jump ${seam.toFixed(4)} ≤ largest normal step ${maxStep.toFixed(4)})`);

// 3. Drive is in the export (Rust running offline): same pattern, drive 0 vs 100%.
await page.locator('.transport input[type=range]').nth(2).fill('0');
const dry = (await exportWav(1, 32)).wav;
await page.locator('.transport input[type=range]').nth(2).fill('1');
const wet = (await exportWav(1, 32)).wav;
check(rms(wet.data[0]) > rms(dry.data[0]) * 1.1, `Drive changes the exported sound (rms ${rms(dry.data[0]).toFixed(3)} → ${rms(wet.data[0]).toFixed(3)})`);

check(errors.length === 0, `no console errors/warnings${errors.length ? ': ' + errors.join(' | ') : ''}`);
await browser.close();
console.log(ok ? '\nALL EXPORT CHECKS PASSED' : '\nSOME CHECKS FAILED');
process.exit(ok ? 0 : 1);
