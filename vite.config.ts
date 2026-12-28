import { createReadStream } from 'fs';
import { readFile } from 'fs/promises';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

/** Only what the hand tracker loads at modelComplexity 0. */
const MEDIAPIPE_FILES = [
  'holistic.js',
  'holistic.binarypb',
  'holistic_solution_packed_assets_loader.js',
  'holistic_solution_packed_assets.data',
  'holistic_solution_simd_wasm_bin.js',
  'holistic_solution_simd_wasm_bin.wasm',
  'holistic_solution_simd_wasm_bin.data',
  'holistic_solution_wasm_bin.js',
  'holistic_solution_wasm_bin.wasm',
  'pose_landmark_lite.tflite',
];

/** Serves the hand tracker from this site instead of a third-party CDN. */
function selfHostMediaPipe(): Plugin {
  const source = path.resolve(__dirname, 'node_modules/@mediapipe/holistic');
  const base = 'mediapipe/holistic/';
  const types: Record<string, string> = { '.js': 'text/javascript', '.wasm': 'application/wasm' };
  return {
    name: 'self-host-mediapipe',
    configureServer(server) {
      server.middlewares.use(`/${base}`, (req, res, next) => {
        const file = (req.url ?? '').split('?')[0].slice(1);
        if (!MEDIAPIPE_FILES.includes(file)) return next();
        res.setHeader('Content-Type', types[path.extname(file)] ?? 'application/octet-stream');
        createReadStream(path.join(source, file)).pipe(res);
      });
    },
    async generateBundle() {
      for (const file of MEDIAPIPE_FILES) {
        this.emitFile({
          type: 'asset',
          fileName: base + file,
          source: await readFile(path.join(source, file)),
        });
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
          'assets/open-sans-latin-wdth-normal-*.woff2',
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
