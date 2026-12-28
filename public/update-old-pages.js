/*
 * Runs inside the service worker. Pages from before src/updates.ts existed cannot
 * move themselves to a new version, and they ask for camera files that are gone.
 * This reloads them once. Newer pages leave the "self-updating" mark and are left
 * alone.
 */
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      if (await caches.has('self-updating')) return;
      await self.clients.claim();
      const pages = await self.clients.matchAll({ type: 'window' });
      // Not waited for: a page cannot load until this worker has finished starting.
      pages.forEach((page) => page.navigate(page.url).catch(() => undefined));
    })()
  );
});
