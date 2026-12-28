import { readFile } from 'fs/promises';
import path from 'path';
import { gzipSync } from 'zlib';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const DETECTOR_BASE = 'detector/';
const modules = (file: string) => path.resolve(__dirname, 'node_modules', file);
const VISION = '@mediapipe/tasks-vision/wasm/';
const ORT = 'onnxruntime-web/dist/';

/** Engines the camera page loads. The models themselves are in public/detector/. */
const ENGINES = [
  modules(`${VISION}vision_wasm_internal.js`),
  modules(`${VISION}vision_wasm_internal.wasm`),
  modules(`${ORT}ort-wasm-simd-threaded.mjs`),
  modules(`${ORT}ort-wasm-simd-threaded.wasm`),
];
const MODELS = ['hand_landmarker.task', 'face_detector.tflite', 'yolox_nano.onnx'].map((file) =>
  path.resolve(__dirname, 'public', DETECTOR_BASE, file)
);

async function detectorFiles(): Promise<Map<string, Buffer>> {
  const files = new Map<string, Buffer>();
  for (const file of ENGINES) files.set(path.basename(file), await readFile(file));
  // Lets the app show the download size and how far along it is. Hosts compress
  // .wasm files on the way, so the size over the network is much smaller.
  const sizes: Record<string, { size: number; transfer: number }> = {};
  for (const file of [...ENGINES, ...MODELS]) {
    if (/\.m?js$/.test(file)) continue;
    const data = await readFile(file);
    const transfer = file.endsWith('.wasm') ? gzipSync(data).length : data.length;
    sizes[path.basename(file)] = { size: data.length, transfer };
  }
  files.set('files.json', Buffer.from(JSON.stringify(sizes)));
  return files;
}

/** Serves the camera's engines from this site instead of a third-party CDN. */
function selfHostDetector(): Plugin {
  const types: Record<string, string> = {
    '.js': 'text/javascript',
    '.mjs': 'text/javascript',
    '.json': 'application/json',
    '.wasm': 'application/wasm',
  };
  return {
    name: 'self-host-detector',
    configureServer(server) {
      const files = detectorFiles();
      server.middlewares.use(`/${DETECTOR_BASE}`, async (req, res, next) => {
        const name = (req.url ?? '').split('?')[0].slice(1);
        const data = (await files).get(name);
        if (!data) return next();
        res.setHeader('Content-Type', types[path.extname(name)] ?? 'application/octet-stream');
        res.end(data);
      });
    },
    async generateBundle() {
      for (const [name, source] of await detectorFiles()) {
        this.emitFile({ type: 'asset', fileName: DETECTOR_BASE + name, source });
      }
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    selfHostDetector(),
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
              sameOrigin && url.pathname.startsWith('/detector/'),
            handler: 'CacheFirst',
            options: { cacheName: 'sign-detector', cacheableResponse: { statuses: [200] } },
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
  worker: { format: 'es' },
  build: {
    target: 'es2020',
  },
});
