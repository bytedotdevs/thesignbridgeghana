import {
  GSLSearchIndexItem,
  GSLCategory,
  GSLDeafSchool,
  GSLManifest,
} from '../types/dictionary';
import type { FigureData } from './signingFigure';

const cache = new Map<string, Promise<unknown>>();

/** Fetches a dictionary file once. A failed load is forgotten so it can be retried. */
function load<T>(file: string): Promise<T> {
  let pending = cache.get(file) as Promise<T> | undefined;
  if (!pending) {
    pending = fetch(`/data/dictionary/${file}`).then((res) => {
      if (!res.ok) throw new Error(`Failed to load ${file} (${res.status})`);
      return res.json() as Promise<T>;
    });
    pending.catch(() => cache.delete(file));
    cache.set(file, pending);
  }
  return pending;
}

export const dictionaryService = {
  getManifest: () => load<GSLManifest>('manifest.json'),
  getSearchIndex: () => load<GSLSearchIndexItem[]>('index.json'),
  getCategories: () => load<GSLCategory[]>('categories.json'),
  /** How the signing figure makes each sign. */
  getFigures: () => load<FigureData>('figures.json'),
  getDeafSchools: () => load<GSLDeafSchool[]>('schools.json'),
};
