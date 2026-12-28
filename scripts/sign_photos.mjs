/**
 * Reads the hands in pictures with the same code the camera page runs.
 *
 *   node scripts/sign_photos.mjs read          rebuild public/data/dictionary/hand-poses.json
 *   node scripts/sign_photos.mjs check <dir>   try the pictures from make_test_frames.py
 *
 * Needs Playwright with Chromium, which is not one of the app's own packages.
 */

import { readFile, readdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public/data/dictionary/hand-poses.json');
const PAGES = 4;
const [mode, dir] = process.argv.slice(2);
if (mode !== 'read' && !(mode === 'check' && dir)) {
  console.error('Use: sign_photos.mjs read, or sign_photos.mjs check <dir>');
  process.exit(1);
}

const signs = JSON.parse(
  await readFile(path.join(ROOT, 'public/data/dictionary/index.json'), 'utf8')
);
const jobs =
  mode === 'read'
    ? signs.map((s) => ({ slug: s.slug, url: s.image, frame: s.frame }))
    : (await readdir(dir))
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
      const [detector, matcher] = await Promise.all([
        import('/src/services/signDetector.ts'),
        import('/src/services/signMatcher.ts'),
      ]);
      window.matcher = matcher;
      window.read = await detector.pictureReader();
    });
    while (next < jobs.length) {
      const batch = jobs.slice(next, (next += 12));
      const read = await page.evaluate(
        async ([batch, mode]) => {
          const { SHAPE_STEPS, closestSigns, unpackPose } = window.matcher;
          if (mode === 'check') {
            window.photos ??= (await (await fetch('/data/dictionary/hand-poses.json')).json()).map(
              (entry) => ({ slug: entry[0], pose: unpackPose(entry) })
            );
          }
          const round = (n) => Math.round(n * 1e4) / 1e4;
          const out = [];
          for (const { slug, url, frame } of batch) {
            const whole = await createImageBitmap(await (await fetch(url)).blob());
            const [x, y, w, h] = frame ?? [0, 0, 1, 1];
            const picture = await createImageBitmap(
              whole,
              Math.round(x * whole.width),
              Math.round(y * whole.height),
              Math.round(w * whole.width),
              Math.round(h * whole.height)
            );
            const pose = await window.read(picture, mode === 'check');
            if (mode === 'check') {
              out.push([slug, closestSigns(pose, window.photos, 4).map((m) => m.slug)]);
              continue;
            }
            const hands = pose.hands.map((hand) => {
              const steps = Int8Array.from(hand.shape, (v) =>
                Math.max(-127, Math.min(127, Math.round(v * SHAPE_STEPS)))
              );
              const packed = btoa(String.fromCharCode(...new Uint8Array(steps.buffer)));
              return [round(hand.x), round(hand.y), round(hand.size), packed];
            });
            const face = pose.face && [pose.face.x, pose.face.y, pose.face.size].map(round);
            out.push([slug, hands, face]);
          }
          return out;
        },
        [batch, mode]
      );
      read.forEach((entry) => results.set(entry[0], entry));
    }
  })
);
await browser.close();
await server.close();

if (mode === 'read') {
  const found = signs.map((s) => results.get(s.slug)).filter((entry) => entry[1].length);
  await writeFile(OUT, `[\n${found.map((entry) => JSON.stringify(entry)).join(',\n')}\n]\n`);
  console.log(`Read hands in ${found.length} of ${signs.length} photos`);
} else {
  const places = [...results.values()].map(([slug, closest]) => closest.indexOf(slug));
  const share = (test) => `${Math.round((places.filter(test).length / places.length) * 100)}%`;
  console.log(
    `${places.length} pictures: right sign first ${share((p) => p === 0)}, ` +
      `in the closest four ${share((p) => p >= 0)}`
  );
}
