import { createHash } from 'crypto';
import { readFile } from 'fs/promises';
import path from 'path';
import { gzipSync } from 'zlib';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const modules = (file: string) => path.resolve(__dirname, 'node_modules', file);
const models = (file: string) => path.resolve(__dirname, 'models', file);

/** Everything the camera page downloads. */
const DETECTOR_FILES = [
  modules('@mediapipe/tasks-vision/wasm/vision_wasm_internal.js'),
  modules('@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm'),
  modules('onnxruntime-web/dist/ort-wasm-simd-threaded.mjs'),
  modules('onnxruntime-web/dist/ort-wasm-simd-threaded.wasm'),
  models('hand_landmarker.task'),
  models('yolo11n-pose.onnx'),
];

/**
 * Serves the camera's engines and models from this site, not a third-party CDN.
 * Their folder is named after their contents, so a phone that kept an older set
 * can never mix it with a newer page.
 */
async function selfHostDetector() {
  const files = new Map<string, Buffer>();
  const hash = createHash('sha256');
  // Lets the page show the download size and how far along it is. Hosts compress
  // .wasm files on the way, so the size over the network is much smaller.
  const sizes: Record<string, { size: number; transfer: number }> = {};
  for (const file of DETECTOR_FILES) {
    const name = path.basename(file);
    const data = await readFile(file);
    files.set(name, data);
    hash.update(name).update(data);
    if (/\.m?js$/.test(name)) continue;
    const transfer = name.endsWith('.wasm') ? gzipSync(data).length : data.length;
    sizes[name] = { size: data.length, transfer };
  }
  const base = `/detector/${hash.digest('hex').slice(0, 10)}/`;
  const types: Record<string, string> = {
    '.js': 'text/javascript',
    '.mjs': 'text/javascript',
    '.wasm': 'application/wasm',
  };
  const plugin: Plugin = {
    name: 'self-host-detector',
    configureServer(server) {
      server.middlewares.use(base, (req, res, next) => {
        const name = (req.url ?? '').split('?')[0].slice(1);
        const data = files.get(name);
        if (!data) return next();
        res.setHeader('Content-Type', types[path.extname(name)] ?? 'application/octet-stream');
        res.end(data);
      });
    },
    generateBundle() {
      for (const [name, source] of files) {
        this.emitFile({ type: 'asset', fileName: base.slice(1) + name, source });
      }
    },
  };
  return { plugin, detector: { base, sizes } };
}

const { plugin, detector } = await selfHostDetector();

export default defineConfig({
  define: { __DETECTOR__: JSON.stringify(detector) },
  plugins: [
    react(),
    plugin,
    VitePWA({
      registerType: 'autoUpdate',
      // src/updates.ts registers it, and moves open pages to a new version.
      injectRegister: false,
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
        // Turning injectRegister off turns these off too, and then a new version waits
        // until every tab is closed.
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        importScripts: ['/update-old-pages.js'],
        // The app, the full word list and the hand photos work offline from the
        // first visit. The 1,514 sign photos (22 MB) are kept as they are viewed,
        // or all at once from the Saved page.
        globPatterns: [
          'index.html',
          'assets/*.{js,css}',
          'assets/open-sans-app-*.woff2',
          'data/dictionary/{index,figures,categories,schools,manifest}.json',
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
            options: { cacheName: 'sign-detector-files', cacheableResponse: { statuses: [200] } },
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
