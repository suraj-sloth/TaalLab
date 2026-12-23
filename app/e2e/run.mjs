// Runs every browser check against a fresh production build.
//   npm run test:e2e
// Builds the app, starts `vite preview` on a spare port, runs e2e/check-*.mjs
// in headless Chromium (Playwright), then stops the server.
import { spawn, execSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, '..');
const PORT = 4179;
const base = `http://localhost:${PORT}/`;

execSync('npm run build', { cwd: app, stdio: 'inherit' });
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { cwd: app, stdio: 'ignore' });

let failed = 0;
try {
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(base)).ok) break;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  for (const f of readdirSync(here).filter((n) => /^check-.*\.mjs$/.test(n)).sort()) {
    console.log(`\n=== ${f}`);
    try {
      execSync(`node ${JSON.stringify(join(here, f))} ${base}`, { stdio: 'inherit' });
    } catch {
      failed++;
    }
  }
} finally {
  server.kill();
}
console.log(failed ? `\n${failed} browser check file(s) failed` : '\nAll browser checks passed');
process.exit(failed ? 1 : 0);
