import { GSLSearchIndexItem } from '../types/dictionary';

/** Must match the runtime cache name in vite.config.ts. */
const PHOTO_CACHE = 'gsl-sign-photos';
const PARALLEL = 8;

export const offlineSupported = (): boolean =>
  'caches' in window && 'serviceWorker' in navigator;

const pathOf = (request: Request): string => new URL(request.url).pathname;

export async function countSavedPhotos(signs: GSLSearchIndexItem[]): Promise<number> {
  const store = await caches.open(PHOTO_CACHE);
  const stored = new Set((await store.keys()).map(pathOf));
  return signs.filter((s) => stored.has(s.image)).length;
}

/** Downloads every sign photo that is not on the device yet. */
export async function savePhotosOffline(
  signs: GSLSearchIndexItem[],
  onProgress: (done: number) => void
): Promise<void> {
  const store = await caches.open(PHOTO_CACHE);
  const stored = new Set((await store.keys()).map(pathOf));
  const queue = signs.map((s) => s.image).filter((src) => !stored.has(src));
  let done = signs.length - queue.length;
  onProgress(done);

  const worker = async () => {
    for (let src = queue.pop(); src; src = queue.pop()) {
      await store.add(src);
      done += 1;
      if (done % 10 === 0 || queue.length === 0) onProgress(done);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
}
