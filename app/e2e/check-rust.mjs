// Browser checks for TaalLab against `vite preview` (production build).
import { chromium } from 'playwright';

const BASE = process.argv[2] ?? 'http://localhost:4173/';
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
const errors = [];
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && errors.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

let ok = true;
const check = (cond, msg) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!cond) ok = false;
};

await page.goto(BASE);
check((await page.title()).includes('TaalLab'), 'page loads');

// 1. Play: the Rust DSP loads and the playhead moves.
await page.getByRole('button', { name: /Play/ }).click();
await page.waitForSelector('.rust.ready', { timeout: 5000 }).catch(() => {});
check(await page.locator('.rust.ready').count() === 1, `Rust badge says ready (got "${await page.locator('.transport .rust').textContent()}")`);
const seen = new Set();
for (let i = 0; i < 20; i++) {
  const now = await page.locator('.num.now').textContent().catch(() => null);
  if (now !== null) seen.add(now.trim());
  await page.waitForTimeout(60);
}
check(seen.size >= 3, `playhead moves while playing (saw ${[...seen].join(' ')})`);
await page.keyboard.press('Space');
check(await page.getByRole('button', { name: /Resume/ }).count() === 1, 'Space pauses playback');

// 2. The Rust Drive inside a real audio thread: render a quiet sine offline at drive 0 and 1.
const workletUrl = await page.evaluate(async () => {
  const html = await (await fetch('/')).text();
  const js = html.match(/src="(\/assets\/index-[^"]+\.js)"/)[1];
  const code = await (await fetch(js)).text();
  return code.match(/\/?assets\/drive\.worklet-[^"'`]+\.js/)[0];
});
const result = await page.evaluate(async (url) => {
  const bytes = await (await fetch('/wasm/taal_dsp.wasm')).arrayBuffer();
  async function render(amount) {
    const sr = 44100;
    const ctx = new OfflineAudioContext(2, sr, sr);
    await ctx.audioWorklet.addModule(url.startsWith('/') ? url : '/' + url);
    const node = new AudioWorkletNode(ctx, 'taal-drive', {
      outputChannelCount: [2],
      processorOptions: { wasmBytes: bytes },
      parameterData: { amount },
    });
    const osc = new OscillatorNode(ctx, { frequency: 110 });
    const g = new GainNode(ctx, { gain: 0.1 });
    osc.connect(g).connect(node).connect(ctx.destination);
    osc.start();
    const buf = await ctx.startRendering();
    const d = buf.getChannelData(0).slice(sr / 2); // second half, after smoothing settles
    const peak = d.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
    return peak;
  }
  return { dry: await render(0), driven: await render(1) };
}, workletUrl);
check(Math.abs(result.dry - 0.1) < 0.002, `drive 0 passes sound unchanged (peak ${result.dry.toFixed(4)}, expected 0.1)`);
check(result.driven > 0.5 && result.driven <= 1.0, `drive 1 saturates a quiet sine up (peak ${result.driven.toFixed(3)})`);

check(errors.length === 0, `no console errors/warnings${errors.length ? ': ' + errors.join(' | ') : ''}`);
await browser.close();
console.log(ok ? '\nALL BROWSER CHECKS PASSED' : '\nSOME CHECKS FAILED');
process.exit(ok ? 0 : 1);
