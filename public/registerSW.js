// Kept for phones that still hold a page from before src/updates.ts, which loads
// this file to find the new version.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js', { scope: '/' }));
}
