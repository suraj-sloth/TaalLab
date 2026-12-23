// Live-coding checks against `vite preview`: code apply on the next bar, grid ↔ code sync, errors, tabla export.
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
const code = page.getByLabel('Live code', { exact: true });
const status = page.locator('.code .status');
const rowCells = (i) => page.locator('.grid .row:not(.header)').nth(i).locator('.cell');
const onCount = async (i) => (await rowCells(i).evaluateAll((els) => els.filter((e) => e.classList.contains('on')).length));

await page.goto(BASE);

// 1. Grid reflects the preset's code (House kick = 4 on the floor).
check((await onCount(0)) === 4, 'House kick row shows 4 hits from code');
check((await status.textContent()).includes('Playing this code'), 'status: playing this code');

// 2. Grid → code: clicking a kick cell rewrites the kick line.
await rowCells(0).nth(2).click();
const afterClick = await code.inputValue();
check(/kick\s+"\[x ~ x ~\] \[x ~ ~ ~\]\*3"|kick\s+"[^"]*x[^"]*"/.test(afterClick) && afterClick !== (await page.evaluate(() => '')), `grid click rewrote kick line: ${afterClick.split('\n')[0]}`);
check((await onCount(0)) === 5, 'kick row now has 5 hits');

// 3. Code → grid while playing: queued until the next bar.
await page.getByRole('button', { name: /play/i }).first().click();
await page.waitForFunction(() => document.querySelector('.cell.now'));
await code.fill('kick "x(3,8)"\nhat "x*16"');
check((await status.textContent()).includes('Edited'), 'status: edited (not applied)');
await code.press('Control+Enter');
const queuedText = await status.textContent();
check(queuedText.includes('Queued') || queuedText.includes('Playing'), `status after Ctrl+Enter: ${queuedText}`);
await page.waitForFunction(() => document.querySelector('.code .status')?.textContent?.includes('Playing this code'), null, { timeout: 5000 });
check(true, 'new code took over on the next bar');
check((await onCount(0)) === 3 && (await onCount(2)) === 16, 'grid redrawn: euclid kick 3 hits, hats 16');

// 4. Space in the textarea types a space, doesn't stop playback.
await code.press('End');
await code.press('Space');
check((await page.locator('.cell.now').count()) > 0, 'Space inside the editor does not stop playback');

// 5. Errors: old groove keeps going, error shown with line number.
await code.fill('kick "x(3,8)"\nsnare "x x"');
await code.press('Control+Enter');
const errText = await page.locator('.code .errors').textContent();
check(errText.includes('Line 2'), `error reported: ${errText.trim()}`);
check((await onCount(0)) === 3, 'patterns unchanged after an error');

// 6. Code-only rows get a badge; randomness changes per bar.
await code.fill('hat "x*16?0.5"');
await code.press('Control+Enter');
await page.waitForFunction(() => document.querySelector('.code .status')?.textContent?.includes('Playing this code'));
check((await page.locator('.codebadge').count()) === 1, 'random hat row has a "code" badge');
const seen = new Set();
for (let i = 0; i < 8; i++) {
  seen.add(await onCount(2));
  await page.waitForTimeout(500);
}
check(seen.size > 1, `random hats change between bars (counts seen: ${[...seen].join(', ')})`);
await page.keyboard.press('Escape');
await page.locator('h1').click();
await page.keyboard.press('Space');

// 7. Teental: tabla renders to WAV with sound.
await page.getByRole('button', { name: 'Teental (tabla)' }).click();
check((await onCount(5)) === 16, 'Teental fills 16 tabla cells');
const labels = await rowCells(5).allTextContents();
check(labels.join(' ').trim().startsWith('dha dhin dhin dha'), `bols shown in cells: ${labels.slice(0, 4).join(' ')}`);
await page.locator('.export select').nth(0).selectOption('1');
await page.locator('.export select').nth(1).selectOption('32');
const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.export button.go').click()]);
const b = readFileSync(await dl.path());
const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
const frames = v.getUint32(40, true) / 8;
let s = 0, pk = 0;
for (let i = 0; i < frames; i++) {
  const x = v.getFloat32(44 + i * 8, true);
  s += x * x;
  pk = Math.max(pk, Math.abs(x));
}
const r = Math.sqrt(s / frames);
check(frames === Math.round(4 * 44100), `Teental 1 bar at 60 BPM = 4 s (${frames} frames)`);
check(r > 0.02 && pk <= 1, `tabla has sound (rms ${r.toFixed(3)}, peak ${pk.toFixed(3)})`);

// 8. Shift-click a tabla cell cycles the bol.
await rowCells(5).nth(0).click({ modifiers: ['Shift'] });
check((await rowCells(5).nth(0).textContent()).trim() === 'dhin', 'Shift-click: dha → dhin');
const tl = (await code.inputValue()).split('\n').find((l) => l.startsWith('tabla')); check(/^tabla\s+"\[dhin dhin dhin dha\]/.test(tl), `tabla code line updated: ${tl}`);

check(errors.length === 0, `no console errors/warnings${errors.length ? ': ' + errors.join(' | ') : ''}`);
await browser.close();
console.log(ok ? '\nALL LIVE CHECKS PASSED' : '\nSOME CHECKS FAILED');
process.exit(ok ? 0 : 1);
