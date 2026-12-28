/**
 * Keeps open pages on the newest version of the site.
 *
 * The service worker saves the site on the device, so a page opened after a
 * release is still the old one while the new one downloads behind it. This moves
 * the page over: at once if it was only just opened, or else when the person goes
 * to another page or comes back after a while, so nothing they typed is lost.
 */

const AWAY_MS = 10 * 60 * 1000;

let registration: ServiceWorkerRegistration | undefined;
let newVersion = false;
let touched = false;
let hiddenAt = 0;

export function keepUpdated(): void {
  // Part of a page can be missing after a release. A fresh copy has it.
  window.addEventListener('vite:preloadError', (event) => {
    const last = Number(sessionStorage.getItem('reloaded-at'));
    if (Date.now() - last < 30_000) return;
    event.preventDefault();
    sessionStorage.setItem('reloaded-at', String(Date.now()));
    window.location.reload();
  });

  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;

  for (const type of ['pointerdown', 'keydown']) {
    window.addEventListener(type, () => (touched = true), { once: true, passive: true });
  }

  let hadWorker = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // The first worker on a device brings nothing new.
    if (!hadWorker) {
      hadWorker = true;
      return;
    }
    newVersion = true;
    if (!touched) window.location.reload();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hiddenAt = Date.now();
    } else if (newVersion && Date.now() - hiddenAt > AWAY_MS) {
      window.location.reload();
    } else {
      registration?.update().catch(() => undefined);
    }
  });

  const register = async () => {
    // Tells public/update-old-pages.js that this page looks after itself.
    await caches.open('self-updating').catch(() => undefined);
    registration = await navigator.serviceWorker.register('/sw.js');
  };
  const start = () => register().catch((err) => console.error('Offline copy not saved:', err));
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}

/** Call after moving to another page of the site. */
export function reloadIfUpdated(): void {
  if (newVersion) window.location.reload();
}

/** Asks the server for a newer version, and waits a little for it to be ready. */
export async function findNewVersion(): Promise<boolean> {
  if (newVersion || !registration) return newVersion;
  await registration.update().catch(() => undefined);
  for (let i = 0; i < 20 && !newVersion; i++) {
    if (!registration.installing && !registration.waiting) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return newVersion;
}
