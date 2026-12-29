/**
 * Checks how often the camera finds the right sign, with the app's own code.
 *
 *   python scripts/make_test_frames.py <dir>
 *   node scripts/check_signs.mjs <dir>
 *
 * Needs Playwright with Chromium, which is not one of the app's own packages.
 */

import { readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGES = 4;
const dir = process.argv[2];
if (!dir) {
  console.error('Use: check_signs.mjs <folder from make_test_frames.py>');
  process.exit(1);
}
const jobs = (await readdir(dir))
  .filter((f) => f.endsWith('.jpg'))
  .map((f) => ({ slug: f.slice(0, -4), url: `/@fs${path.resolve(dir, f)}` }));

const server = await createServer({
  root: ROOT,
  server: { port: 0, fs: { strict: false }, hmr: false },
  logLevel: 'error',
});
await server.listen();
const base = `http://localhost:${server.httpServer.address().port}`;
const browser = await chromium.launch();
const results = new Map();
let next = 0;

await Promise.all(
  Array.from({ length: PAGES }, async () => {
    const page = await browser.newPage();
    page.on('pageerror', (err) => console.error(err.message));
    await page.goto(`${base}/robots.txt`);
    await page.evaluate(async () => {
      await import('/@vite/env'); // Holds the values that vite.config.ts defines.
      const [detector, matcher] = await Promise.all([
        import('/src/services/signDetector.ts'),
        import('/src/services/signMatcher.ts'),
      ]);
      window.matcher = matcher;
      window.read = await detector.pictureReader();
    });
    while (next < jobs.length) {
      const batch = jobs.slice(next, (next += 12));
      const read = await page.evaluate(async (batch) => {
        const { closestSigns, unpackSign } = window.matcher;
        window.signs ??= (
          await (await fetch('/data/dictionary/figures.json')).json()
        ).signs.map(unpackSign);
        const out = [];
        for (const { slug, url } of batch) {
          const pose = await window.read(
            await createImageBitmap(await (await fetch(url)).blob())
          );
          out.push([slug, closestSigns(pose, window.signs, 4).map((m) => m.slug)]);
        }
        return out;
      }, batch);
      read.forEach((entry) => results.set(entry[0], entry));
    }
  })
);
await browser.close();
await server.close();

const places = [...results.values()].map(([slug, closest]) => closest.indexOf(slug));
const share = (test) => `${Math.round((places.filter(test).length / places.length) * 100)}%`;
console.log(
  `${places.length} pictures: right sign first ${share((p) => p === 0)}, ` +
    `in the closest four ${share((p) => p >= 0)}`
);
