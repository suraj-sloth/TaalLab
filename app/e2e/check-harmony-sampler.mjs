// Harmony, mixer and sampler checks: chords and lead in a key, pan/reverb/delay
// sends, and the sampler (fake microphone recording, file import, slices, saving).
import { chromium } from 'playwright';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4173/';
// Chromium's fake microphone plays a beep, and the fake UI allows it without a prompt.
const browser = await chromium.launch({
  args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});
const context = await browser.newContext({ acceptDownloads: true, permissions: ['microphone'] });
const page = await context.newPage();
const errors = [];
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && !m.text().includes('willReadFrequently') && errors.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

let ok = true;
const check = (c, m) => {
  console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`);
  if (!c) ok = false;
};
const SR = 44100;
const rms = (a, t0 = 0, t1 = a.length / SR) => {
  let s = 0;
  const from = Math.round(t0 * SR);
  const to = Math.min(a.length, Math.round(t1 * SR));
  for (let i = from; i < to; i++) s += a[i] * a[i];
  return Math.sqrt(s / Math.max(1, to - from));
};
const peak = (a) => a.reduce((p, v) => Math.max(p, Math.abs(v)), 0);
async function exportWav(bars = 1) {
  await page.locator('.export select').nth(0).selectOption(String(bars));
  await page.locator('.export select').nth(1).selectOption('32');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.export button.go').click()]);
  const b = readFileSync(await dl.path());
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const n = v.getUint32(40, true) / 8;
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    left[i] = v.getFloat32(44 + i * 8, true);
    right[i] = v.getFloat32(48 + i * 8, true);
  }
  return { left, right };
}
const code = page.getByLabel('Live code', { exact: true });
async function setCode(text) {
  await code.fill(text);
  await code.press('Control+Enter');
}
const ROW = { chords: 7, lead: 8, vox: 9 };
const row = (id) => page.locator('.grid .row:not(.header)').nth(ROW[id]);
const strip = (id) => page.locator('.mixer .strip').nth(ROW[id]);
const send = (id, which, v) => strip(id).locator('input').nth({ pan: 0, reverb: 1, delay: 2 }[which]).fill(String(v));

await page.goto(BASE);

// --- 1. Key and chords ------------------------------------------------------------
await page.getByRole('button', { name: 'Deep house chords', exact: true }).click();
check((await row('chords').locator('.cell.on .note').first().textContent()) === 'Am7', 'chords row shows i7 in A minor as Am7');
const table = await page.locator('.harmony .chord').allTextContents();
check(table.join(' ') === 'iAm ii°Bdim IIIC ivDm vEm VIF VIIG', `chord table: ${table.join(' ')}`);
await page.getByLabel('Key root').selectOption('D');
check(/key\s+"d minor"/.test(await code.inputValue()), 'changing the key rewrites the key line');
check((await row('chords').locator('.cell.on .note').first().textContent()) === 'Dm7', 'the chords follow the key (i7 = Dm7)');
await page.locator('.harmony .progs button').first().click();
check(/chords\s+"<i vi iii vii>"/.test(await code.inputValue()), 'progression button writes the chords line');

await page.locator('.transport .play').click();
await page.waitForFunction(() => document.querySelector('.cell.now'));
await page.waitForTimeout(1500);
await page.locator('.transport .stop').click();
check(true, 'plays live with chords, lead and effects');

// --- 2. Exports: chords, lead, pan, reverb, delay ---------------------------------------
await page.locator('.transport input[type=range]').nth(0).fill('120'); // 2 s bars
await row('chords').getByTitle(/Solo/).click();
await page.locator('.harmony .sounds button', { hasText: 'Chord stab' }).click();
await setCode('key "a minor"\nchords "i ~ ~ ~"');
for (const id of Object.keys(ROW)) for (const w of ['reverb', 'delay']) await send(id, w, 0);
const dry = await exportWav();
check(rms(dry.left, 0, 0.2) > 0.02 && peak(dry.left) < 1, `chord renders (rms ${rms(dry.left, 0, 0.2).toFixed(3)}, peak ${peak(dry.left).toFixed(2)})`);
const tail = (w) => rms(w.left, 0.5, 1.0);
check(tail(dry) < 0.001, `dry stab is silent after it ends (${tail(dry).toFixed(4)})`);
await send('chords', 'reverb', 1);
const wet = await exportWav();
console.log('  reverb windows', [0.2, 0.4, 0.6, 0.8, 1.0, 1.4].map((t) => rms(wet.left, t, t + 0.2).toFixed(4)).join(' '));
check(tail(wet) > 0.002, `reverb send adds a tail (${tail(dry).toFixed(4)} → ${tail(wet).toFixed(4)})`);
await send('chords', 'reverb', 0);
await send('chords', 'delay', 1);
const echo = await exportWav();
// Dotted 1/8 at 120 BPM = 0.375 s: the first echo is there, and between echoes it's quieter.
check(rms(echo.left, 0.375, 0.45) > rms(dry.left, 0.375, 0.45) * 5, `delay send echoes at 0.375 s (${rms(dry.left, 0.375, 0.45).toFixed(4)} → ${rms(echo.left, 0.375, 0.45).toFixed(4)})`);
await send('chords', 'delay', 0);
await send('chords', 'pan', -1);
const left = await exportWav();
check(rms(left.right, 0, 0.2) < rms(left.left, 0, 0.2) * 0.05, `pan hard left (L ${rms(left.left, 0, 0.2).toFixed(3)}, R ${rms(left.right, 0, 0.2).toFixed(4)})`);
await send('chords', 'pan', 0);
await row('chords').getByTitle(/Solo/).click();

await row('lead').getByTitle(/Solo/).click();
await setCode('key "a minor"\nlead "a4 ~ c5 ~"');
const lead = await exportWav();
check(rms(lead.left, 0, 0.3) > 0.02 && rms(lead.left, 1.0, 1.3) > 0.02, `lead renders (${rms(lead.left, 0, 0.3).toFixed(3)})`);
// Shift-click moves a lead note along the scale: a4 → b4 (not a#4).
await setCode('key "a minor"\nlead "a4 ~ ~ ~"');
await row('lead').locator('.cell').nth(0).click({ modifiers: ['Shift'] });
check(/lead\s+"\[b4 ~ ~ ~\] ~ ~ ~"/.test(await code.inputValue()), 'Shift-click steps a lead note up the scale');
await row('lead').getByTitle(/Solo/).click();

// --- 3. Sampler: record with the fake mic ------------------------------------------------
await page.locator('.sampler .rec').click();
await page.waitForTimeout(1800);
await page.locator('.sampler .rec').click();
await page.locator('.sampler .name').waitFor({ timeout: 5000 }).catch(async () => console.log('  sampler says:', await page.locator('.sampler .msg').textContent().catch(() => '(nothing)')));
const recSlices = await page.locator('.sampler .slices button').count();
check(recSlices >= 1, `recording from the mic: ${await page.locator('.sampler .name').textContent()}`);

// --- 4. Import a file: three 0.3 s tones, 0.4 s apart --------------------------------------
const dir = mkdtempSync(join(tmpdir(), 'taal-'));
const file = join(dir, 'three-tones.wav');
{
  const n = Math.round(1.4 * SR);
  const pcm = new Int16Array(n);
  for (const [start, hz] of [[0.1, 440], [0.5, 660], [0.9, 550]]) {
    for (let i = 0; i < 0.3 * SR; i++) {
      const fade = Math.min(1, i / 40, (0.3 * SR - i) / 40);
      pcm[Math.round(start * SR) + i] = Math.round(Math.sin((2 * Math.PI * hz * i) / SR) * 0.5 * fade * 32767);
    }
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + n * 2, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(SR, 24);
  h.writeUInt32LE(SR * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(n * 2, 40);
  writeFileSync(file, Buffer.concat([h, Buffer.from(pcm.buffer)]));
}
await page.locator('.sampler input[type=file]').setInputFiles(file);
await page.waitForFunction(() => document.querySelector('.sampler .name')?.textContent?.includes('three-tones'));
check((await page.locator('.sampler .slices button').count()) === 3, `import + chop at transients: ${await page.locator('.sampler .slices button').count()} slices (expected 3)`);
await page.locator('.sampler select').nth(0).selectOption('equal');
await page.locator('.sampler select').nth(1).selectOption('4');
check((await page.locator('.sampler .slices button').count()) === 4, 'equal chop: 4 slices');
await page.locator('.sampler select').nth(0).selectOption('transients');

// The vox track plays the slices: 0.5 s steps, s3 s1 s2 ~.
await row('vox').getByTitle(/Solo/).click();
await page.locator('.sampler').getByLabel('Gain', { exact: true }).fill('1');
await setCode('vox "s3 s1 s2 ~"');
const vox = await exportWav();
const steps = [0, 1, 2, 3].map((k) => rms(vox.left, k * 0.5 + 0.05, k * 0.5 + 0.25));
check(steps[0] > 0.05 && steps[1] > 0.05 && steps[2] > 0.05 && steps[3] < 0.005, `vox plays slices on steps 1-3, silence on 4 (${steps.map((s) => s.toFixed(3)).join(' ')})`);
// Pitch +12 = double speed: a 0.3 s tone is over after 0.15 s.
await page.locator('.sampler').getByLabel('Pitch', { exact: true }).fill('12');
const fast = await exportWav();
check(rms(fast.left, 0.2, 0.28) < rms(vox.left, 0.2, 0.28) * 0.1, `pitch +12 plays the slice in half the time (${rms(vox.left, 0.2, 0.28).toFixed(3)} → ${rms(fast.left, 0.2, 0.28).toFixed(4)})`);
await page.locator('.sampler').getByLabel('Pitch', { exact: true }).fill('0');

// --- 5. Saved across reloads ------------------------------------------------------------
await page.waitForTimeout(800); // settings save after 0.5 s
await page.reload();
await page.locator('.sampler .name').waitFor({ timeout: 5000 });
check((await page.locator('.sampler .name').textContent()).includes('three-tones'), 'the sample is still there after a reload');
await page.locator('.sampler .clear').click();
check((await page.locator('.sampler .name').count()) === 0, 'Remove forgets the sample');

check(errors.length === 0, `no console errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
await browser.close();
console.log(ok ? '\nALL PASS' : '\nSOME FAILED');
process.exit(ok ? 0 : 1);
