// Acid Box checks: the Rust TB-303-style voice in the real app (live and in WAV exports).
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:4173/';
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ acceptDownloads: true });
const errors = [];
// (The willReadFrequently warning comes from this script reading canvas pixels, not from the app.)
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && !m.text().includes('willReadFrequently') && errors.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

let ok = true;
const check = (c, m) => {
  console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`);
  if (!c) ok = false;
};
const rms = (a, from = 0, to = a.length) => {
  let s = 0;
  for (let i = from; i < to; i++) s += a[i] * a[i];
  return Math.sqrt(s / Math.max(1, to - from));
};
const brightness = (a) => {
  let d = 0;
  for (let i = 1; i < a.length; i++) d += (a[i] - a[i - 1]) ** 2;
  return Math.sqrt(d / a.length) / rms(a);
};
async function exportWav(bars = 1) {
  await page.locator('.export select').nth(0).selectOption(String(bars));
  await page.locator('.export select').nth(1).selectOption('32');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.export button.go').click()]);
  const b = readFileSync(await dl.path());
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const n = v.getUint32(40, true) / 8;
  const left = new Float32Array(n);
  for (let i = 0; i < n; i++) left[i] = v.getFloat32(44 + i * 8, true);
  return left;
}
const code = page.getByLabel('Live code', { exact: true });
async function setCode(text) {
  await code.fill(text);
  await code.press('Control+Enter');
}
const knob = (label, v) => page.locator('.acid').getByLabel(label, { exact: true }).fill(String(v));
const ACID_ROW = 6;
const acidCells = () => page.locator('.grid .row:not(.header)').nth(ACID_ROW).locator('.cell');

await page.goto(BASE);

// --- 1. Preset, grid marks, live playback -------------------------------------------
await page.getByRole('button', { name: 'Acid house', exact: true }).click();
check((await acidCells().locator('.on').count()) === 0 && (await page.locator('.grid .row:not(.header)').nth(ACID_ROW).locator('.cell.on').count()) === 15, 'acid row shows the 15-note line');
check((await page.locator('.cell.acid.acc').count()) === 4 && (await page.locator('.cell.acid.slide').count()) === 4, 'accents and slides marked in the grid');
await page.locator('.transport .play').click();
await page.waitForFunction(() => document.querySelector('.cell.now'));
await page.waitForTimeout(800);
check((await page.locator('.acid .rust').textContent()).includes('ready'), 'Acid Box Rust voice: ready');
const pixels = await page.evaluate(() => {
  const c = document.querySelector('.acid canvas[aria-label="Waveform"]');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 1] > 180 && d[i + 2] < 140) n++;
  return n;
});
check(pixels > 100, `acid scope shows the live waveform (${pixels} px)`);
await page.locator('.transport .stop').click();

// --- 2. Exports: the Rust voice renders offline, and every knob reaches it ------------
await page.locator('.grid .row:not(.header)').nth(ACID_ROW).getByTitle(/Solo/).click();
await setCode('acid "a1*8"');
await knob('Env mod', 0);
await knob('Resonance', 0);
await knob('Distortion', 0);
await knob('Cutoff', 0); // 60 Hz
const dark = await exportWav();
await knob('Cutoff', 1); // 5 kHz
const bright = await exportWav();
check(rms(dark) > 0.005 && rms(bright) > 0.02, `acid renders in the WAV (rms ${rms(dark).toFixed(3)} / ${rms(bright).toFixed(3)})`);
check(brightness(bright) > brightness(dark) * 3, `cutoff knob: ${brightness(dark).toFixed(3)} → ${brightness(bright).toFixed(3)}`);
await knob('Cutoff', 0.45);
const clean = await exportWav();
await knob('Distortion', 1);
const dirty = await exportWav();
check(rms(dirty) > rms(clean) * 1.3, `distortion: rms ${rms(clean).toFixed(3)} → ${rms(dirty).toFixed(3)}`);
await knob('Distortion', 0);

// Slide: "a1- a2" holds the gate across the step boundary; "a1 a2" leaves a gap.
await page.locator('.transport input[type=range]').nth(0).fill('120'); // 2 s bar, 1 s per step
const sr = 44100;
await setCode('acid "a1 a2"');
const plain = await exportWav();
await setCode('acid "a1- a2"');
const slid = await exportWav();
const gap = (a) => rms(a, Math.round(0.7 * sr), Math.round(0.95 * sr));
check(gap(plain) < 0.002 && gap(slid) > 0.02, `slide holds the note into the next (gap rms ${gap(plain).toFixed(4)} vs ${gap(slid).toFixed(4)})`);
// Count zero crossings in 50 ms windows just after the step change: a slide rises gradually, a jump doesn't.
const zc = (a, t0) => {
  let n = 0;
  for (let i = Math.round(t0 * sr) + 1; i < Math.round((t0 + 0.05) * sr); i++) if (a[i - 1] < 0 && a[i] >= 0) n++;
  return n;
};
check(zc(slid, 1.0) < zc(slid, 1.3), `slide glides up in pitch (${zc(slid, 1.0)} → ${zc(slid, 1.3)} cycles per 50 ms)`);

// Accent: the accented note is louder.
await setCode('acid "a1 a1^"');
const acc = await exportWav();
const first = rms(acc, 0, Math.round(0.5 * sr));
const second = rms(acc, Math.round(1.0 * sr), Math.round(1.5 * sr));
check(second > first * 1.3, `accent is louder (${first.toFixed(3)} → ${second.toFixed(3)})`);

// --- 3. Grid: Ctrl/⌘-click cycles accent and slide -----------------------------------
await setCode('acid "a1 ~ ~ ~"');
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
const seen = [];
for (let i = 0; i < 4; i++) {
  await acidCells().nth(0).click({ modifiers: [mod] });
  seen.push(/acid\s+"([^"]*)"/.exec(await code.inputValue())[1]);
}
check(seen.join(' | ') === '[a1^ ~ ~ ~] ~ ~ ~ | [a1- ~ ~ ~] ~ ~ ~ | [a1^- ~ ~ ~] ~ ~ ~ | [a1 ~ ~ ~] ~ ~ ~', `marks cycle: ${seen.join(' | ')}`);
await acidCells().nth(0).click({ modifiers: ['Shift'] });
check(/acid\s+"\[a#1 /.test(await code.inputValue()), 'Shift-click raises the acid note a semitone');

// --- 4. Keyboard plays the acid voice ---------------------------------------------------
await page.getByRole('radio', { name: 'Acid' }).click();
await page.locator('h1').click();
await page.keyboard.down('KeyH');
await page.waitForTimeout(300);
const kbPixels = await page.evaluate(() => {
  const c = document.querySelector('.acid canvas[aria-label="Waveform"]');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 1] > 180 && d[i + 2] < 140) n++;
  return n;
});
await page.keyboard.up('KeyH');
check(kbPixels > 100, `keyboard plays the acid voice (${kbPixels} px on its scope)`);

// --- 5. Ear challenge ------------------------------------------------------------------
await page.locator('.acid').getByRole('button', { name: 'Start challenge' }).click();
await page.locator('.acid .challenge .row').nth(1).getByRole('button').first().click();
const result = await page.locator('.acid .result').textContent();
check(/Right!|Not quite/.test(result), `challenge answers: ${result.trim().slice(0, 60)}…`);

check(errors.length === 0, `no console errors/warnings${errors.length ? ': ' + errors.join(' | ') : ''}`);
await browser.close();
console.log(ok ? '\nALL ACID CHECKS PASSED' : '\nSOME CHECKS FAILED');
process.exit(ok ? 0 : 1);
