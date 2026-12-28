import { readFile } from 'fs/promises';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const TRACKER_BASE = 'mediapipe/holistic-slim/';
const TRACKER_SOURCE = path.resolve(__dirname, 'node_modules/@mediapipe/holistic');
const PACK = 'holistic_solution_packed_assets.data';
const PACK_LOADER = 'holistic_solution_packed_assets_loader.js';

/** Only what the hand tracker loads at modelComplexity 0. */
const TRACKER_FILES = [
  'holistic.js',
  'holistic.binarypb',
  'holistic_solution_simd_wasm_bin.js',
  'holistic_solution_simd_wasm_bin.wasm',
  'holistic_solution_wasm_bin.js',
  'holistic_solution_wasm_bin.wasm',
  'pose_landmark_lite.tflite',
];

/**
 * Models in the pack that this app never runs: Holistic finds hands from the
 * body pose, not the palm detectors, and refineFaceLandmarks is off.
 */
const UNUSED_MODELS = /palm_detection_(full|lite)|face_landmark_with_attention/;

/** Rebuilds the model pack without the unused models (16.9 MB to 10.1 MB). */
async function slimPack(): Promise<[string, Buffer][]> {
  const pack = await readFile(path.join(TRACKER_SOURCE, PACK));
  const loader = await readFile(path.join(TRACKER_SOURCE, PACK_LOADER), 'utf8');
  const list = loader.match(/"files": (\[.*?\])/);
  if (!list) throw new Error('The hand tracker loader has changed. Check slimPack().');

  let end = 0;
  const parts: Buffer[] = [];
  const files = (JSON.parse(list[1]) as { filename: string; start: number; end: number }[])
    .filter((file) => !UNUSED_MODELS.test(file.filename))
    .map((file) => {
      const part = pack.subarray(file.start, file.end);
      parts.push(part);
      const start = end;
      end += part.length;
      return { ...file, start, end };
    });
  const slimLoader = loader
    .replace(list[1], JSON.stringify(files))
    .replace(/"remote_package_size": \d+/, `"remote_package_size": ${end}`);
  return [
    [PACK, Buffer.concat(parts)],
    [PACK_LOADER, Buffer.from(slimLoader)],
  ];
}

async function trackerFiles(): Promise<Map<string, Buffer>> {
  const files = new Map<string, Buffer>(await slimPack());
  for (const file of TRACKER_FILES) {
    files.set(file, await readFile(path.join(TRACKER_SOURCE, file)));
  }
  // Lets the app show the download size and how far along it is.
  const sizes = Object.fromEntries([...files].map(([name, data]) => [name, data.length]));
  files.set('files.json', Buffer.from(JSON.stringify(sizes)));
  return files;
}

/** Serves the hand tracker from this site instead of a third-party CDN. */
function selfHostMediaPipe(): Plugin {
  const types: Record<string, string> = {
    '.js': 'text/javascript',
    '.json': 'application/json',
    '.wasm': 'application/wasm',
  };
  return {
    name: 'self-host-mediapipe',
    configureServer(server) {
      const files = trackerFiles();
      server.middlewares.use(`/${TRACKER_BASE}`, async (req, res, next) => {
        const name = (req.url ?? '').split('?')[0].slice(1);
        const data = (await files).get(name);
        if (!data) return next();
        res.setHeader('Content-Type', types[path.extname(name)] ?? 'application/octet-stream');
        res.end(data);
      });
    },
    async generateBundle() {
      for (const [name, source] of await trackerFiles()) {
        this.emitFile({ type: 'asset', fileName: TRACKER_BASE + name, source });
      }
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    selfHostMediaPipe(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'SignBridge Ghana',
        short_name: 'SignBridge',
        description:
          'The Ghanaian Sign Language dictionary: 1,514 photographed signs, the alphabet, numbers and a sign translator.',
        theme_color: '#88fd66',
        background_color: '#ffffff',
        display: 'standalone',
        orientation: 'any',
        start_url: '/',
        lang: 'en-GH',
        icons: [
          {
            src: '/icons/favicon-16.png',
            sizes: '16x16',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/favicon-32.png',
            sizes: '32x32',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/shortcut-icon-96.png',
            sizes: '96x96',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/apple-touch-icon.png',
            sizes: '180x180',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/pwa-icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/maskable-icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: '/icons/pwa-icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/maskable-icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
        categories: ['education', 'accessibility', 'utilities'],
        screenshots: [
          {
            src: '/images/og-social-share.png',
            sizes: '1200x630',
            type: 'image/png',
            form_factor: 'wide',
            label: 'SignBridge Ghana, Ghanaian Sign Language',
          },
        ],
        shortcuts: [
          {
            name: 'Translate',
            short_name: 'Translate',
            description: 'Turn words into signs',
            url: '/translate',
            icons: [{ src: '/icons/shortcut-icon-96.png', sizes: '96x96' }],
          },
          {
            name: 'Dictionary',
            short_name: 'Dictionary',
            description: 'Browse the GSL dictionary',
            url: '/dictionary',
            icons: [{ src: '/icons/shortcut-icon-96.png', sizes: '96x96' }],
          },
        ],
      },
      workbox: {
        cleanupOutdatedCaches: true,
        // The app, the full word list and the hand photos work offline from the
        // first visit. The 1,514 sign photos (22 MB) are kept as they are viewed,
        // or all at once from the Saved page.
        globPatterns: [
          'index.html',
          'assets/*.{js,css}',
          'assets/open-sans-app-*.woff2',
          'data/dictionary/{index,categories,schools,manifest}.json',
          'data/dictionary/images/hands/*.webp',
          'images/brand-symbol-s.png',
          'icons/favicon-32.png',
        ],
        navigateFallback: '/index.html',
        runtimeCaching: [
          {
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && url.pathname.startsWith('/data/dictionary/images/'),
            handler: 'CacheFirst',
            options: {
              // Must match PHOTO_CACHE in src/services/offlineService.ts.
              cacheName: 'gsl-sign-photos',
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && url.pathname.startsWith('/mediapipe/'),
            handler: 'CacheFirst',
            options: { cacheName: 'hand-tracker', cacheableResponse: { statuses: [200] } },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 3000,
    open: false,
  },
  build: {
    target: 'es2020',
  },
});
