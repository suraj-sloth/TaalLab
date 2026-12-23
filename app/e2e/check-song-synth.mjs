// Song mode + Synth Anatomy checks against `vite preview`.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:4173/';
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ acceptDownloads: true });
const errors = [];
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && errors.push(`${m.type()}: ${m.text()}`));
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
async function exportWav(choice) {
  await page.locator('.export select').nth(0).selectOption(String(choice));
  await page.locator('.export select').nth(1).selectOption('32');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.export button.go').click()]);
  const b = readFileSync(await dl.path());
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const n = v.getUint32(40, true) / 8;
  const left = new Float32Array(n);
  for (let i = 0; i < n; i++) left[i] = v.getFloat32(44 + i * 8, true);
  return { name: dl.suggestedFilename(), left };
}
const code = page.getByLabel('Live code', { exact: true });
const pos = () => page.locator('.song .pos').textContent();
const playBtn = page.locator('.transport .play');

await page.goto(BASE);

// --- 1. Song demo: timeline and whole-song export ---------------------------------
await page.getByRole('button', { name: 'Song demo' }).click();
const parts = await page.locator('.timeline .part .name').allTextContents();
check(parts.join(' ') === 'intro build drop break drop intro', `timeline shows sections: ${parts.join(' ')}`);
check((await pos()).includes('/ 64'), `song is 64 bars (${(await pos()).replace(/\s+/g, ' ').trim()})`);

const song = await exportWav('song');
const bar = (60 / 124) * 4;
const sr = 44100;
check(song.name === 'taallab-song-124bpm-song.wav', `file name ${song.name}`);
check(song.left.length === Math.round((64 * bar + 2) * sr), `whole song + 2 s tail = ${(song.left.length / sr).toFixed(2)} s`);
const sec = (b0, b1) => rms(song.left, Math.round(b0 * bar * sr), Math.round(b1 * bar * sr));
const intro = sec(0, 8), build = sec(8, 15), roll = sec(15, 16), drop = sec(16, 32), brk = sec(32, 40);
console.log(`      clap-roll bar rms ${roll.toFixed(3)}`);
check(drop > build && build > intro, `energy rises: intro ${intro.toFixed(3)} → build ${build.toFixed(3)} → drop ${drop.toFixed(3)}`);
check(brk < drop, `break is calmer than the drop (${brk.toFixed(3)} < ${drop.toFixed(3)})`);
check(rms(song.left, 0, 200) < 0.2 && song.left[0] === 0, 'starts from silence (no warm-up tails)');
const tail = rms(song.left, song.left.length - Math.round(0.3 * sr));
check(tail < 0.005, `ends quietly after the tail (last 0.3 s rms ${tail.toExponential(1)})`);

// --- 2. Start position, pause / resume, stop ---------------------------------------
await page.locator('.timeline .part').nth(2).click(); // drop
check((await pos()).includes('Bar 17'), 'clicking "drop" moves the start to bar 17');
check(await page.locator('.grid .row:not(.header)').nth(4).locator('.cell.on').count() > 0, 'grid shows the drop scene (bass row has notes)');
await playBtn.click();
await page.waitForFunction(() => document.querySelector('.cell.now'));
await page.waitForTimeout(300);
await page.keyboard.press('Space');
check((await playBtn.textContent()).includes('Resume'), 'Space pauses (button says Resume)');
await page.locator('.transport .stop').click();
check((await playBtn.textContent()).includes('Play') && (await pos()).includes('Bar 17'), 'Stop returns to the start position (bar 17)');

// --- 3. A tiny fast song plays through its scenes and stops at the end ----------------
await code.fill('scene a\nkick "x*4"\nscene b\nclap "x*4"\nsong "a b"');
await code.press('Control+Enter');
await page.locator('.transport input[type=range]').nth(0).fill('160'); // 1.5 s per bar
await page.locator('.timeline .part').nth(0).click();
await playBtn.click();
const seenScenes = new Set();
const t0 = Date.now();
while (Date.now() - t0 < 7000) {
  const p = (await pos()).replace(/\s+/g, ' ');
  const m = /· (\w+) bar/.exec(p);
  if (m) seenScenes.add(m[1]);
  if ((await playBtn.textContent()).includes('Play')) break;
  await page.waitForTimeout(100);
}
check(seenScenes.has('a') && seenScenes.has('b'), `played scene a then b (${[...seenScenes].join(', ')})`);
check((await playBtn.textContent()).includes('Play'), `stopped by itself after the song + tail (${((Date.now() - t0) / 1000).toFixed(1)} s)`);

// Scenes without a song: tabs, loops one scene.
await code.fill('scene a\nkick "x*4"\nscene b\nclap "x*4"');
await code.press('Control+Enter');
check((await page.locator('.song .tab').allTextContents()).join() === 'a,b', 'no song line: scene tabs a, b');
await page.locator('.song .tab').nth(1).click();
check(await page.locator('.grid .row:not(.header)').nth(1).locator('.cell.on').count() === 4, 'clicking tab b shows its clap in the grid');
await page.locator('.grid .row:not(.header)').nth(0).locator('.cell').nth(0).click();
check((await code.inputValue()) === 'scene a\nkick "x*4"\nscene b\nclap "x*4"\nkick  "[x ~ ~ ~] ~ ~ ~"', `grid click wrote into scene b:\n${await code.inputValue()}`);

// --- 4. Synth: keyboard, scope, knobs change the sound, challenge ----------------------
await page.getByRole('button', { name: 'House', exact: true }).click();
await page.locator('h1').click();
await page.keyboard.down('KeyH'); // A1 at octave 1
await page.waitForTimeout(250);
const downKeys = await page.locator('.keyboard .key.down').count();
const scopePixels = await page.evaluate(() => {
  const c = document.querySelector('canvas[aria-label="Waveform of the bass"]');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 2] > 200 && d[i] > 150) n++;
  return n;
});
await page.keyboard.up('KeyH');
check(downKeys === 1, 'pressing H lights up one key');
check(scopePixels > 100, `scope draws the live waveform (${scopePixels} px)`);
check((await page.locator('.keyboard .key.down').count()) === 0, 'releasing H releases the key');

// Cutoff knob changes the exported bass: solo bass, compare brightness.
await page.locator('.grid .row:not(.header)').nth(4).getByTitle(/Solo/).click();
const brightness = (a) => {
  const d = new Float32Array(a.length - 1);
  for (let i = 1; i < a.length; i++) d[i - 1] = a[i] - a[i - 1];
  return rms(d) / rms(a);
};
await page.locator('.synth').getByLabel('Env amount', { exact: true }).fill('0');
await page.locator('.synth').getByLabel('Cutoff', { exact: true }).fill('0'); // 40 Hz
const dark = brightness((await exportWav(1)).left);
await page.locator('.synth').getByLabel('Cutoff', { exact: true }).fill('1'); // 8 kHz
const bright = brightness((await exportWav(1)).left);
check(bright > dark * 3, `cutoff knob reaches the export (brightness ${dark.toFixed(4)} → ${bright.toFixed(4)})`);
await page.locator('.synth').getByLabel('Gate', { exact: true }).fill('0.1');
const shortNotes = rms((await exportWav(1)).left);
await page.locator('.synth').getByLabel('Gate', { exact: true }).fill('1');
const longNotes = rms((await exportWav(1)).left);
check(longNotes > shortNotes * 1.3, `gate knob: longer notes = more energy (${shortNotes.toFixed(3)} → ${longNotes.toFixed(3)})`);

// Hovering a knob explains it.
await page.locator('.synth').getByLabel('Resonance', { exact: true }).hover();
check((await page.locator('.synth .info').textContent()).includes('Resonance'), 'hovering Resonance shows its explanation');

await page.locator('.synth').getByRole('button', { name: 'Start challenge' }).click();
await page.locator('.synth .challenge .row').nth(1).getByRole('button').first().click();
const result = await page.locator('.synth .challenge .result').textContent();
check(/Right!|Not quite\./.test(result) && (await page.locator('.synth .challenge').textContent()).includes('Score: '), `challenge answers: ${result.slice(0, 70)}…`);

check(errors.length === 0, `no console errors/warnings${errors.length ? ': ' + errors.join(' | ') : ''}`);
await browser.close();
console.log(ok ? '\nALL SONG + SYNTH CHECKS PASSED' : '\nSOME CHECKS FAILED');
process.exit(ok ? 0 : 1);
