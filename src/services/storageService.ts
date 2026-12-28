import { FavoriteItem } from '../types/dictionary';

const FAVORITES_KEY = 'signbridge_gsl_favorites_v1';

export const storageService = {
  getFavorites(): FavoriteItem[] {
    try {
      const data = localStorage.getItem(FAVORITES_KEY);
      return data ? JSON.parse(data) : [];
    } catch (e) {
      console.error('Failed to load favorites from localStorage', e);
      return [];
    }
  },

  isFavorite(id: string): boolean {
    const favorites = this.getFavorites();
    return favorites.some((f) => f.id === id);
  },

  addFavorite(item: Omit<FavoriteItem, 'savedAt'> & { savedAt?: string }): FavoriteItem[] {
    const favorites = this.getFavorites();
    if (!favorites.some((f) => f.id === item.id)) {
      const updated = [
        {
          ...item,
          savedAt: item.savedAt || new Date().toISOString(),
        },
        ...favorites,
      ];
      try {
        localStorage.setItem(FAVORITES_KEY, JSON.stringify(updated));
      } catch (e) {
        console.error('Failed to save favorite', e);
      }
      return updated;
    }
    return favorites;
  },

  removeFavorite(id: string): FavoriteItem[] {
    const favorites = this.getFavorites();
    const updated = favorites.filter((f) => f.id !== id);
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(updated));
    } catch (e) {
      console.error('Failed to remove favorite', e);
    }
    return updated;
  },

  updateFavoriteNote(id: string, note: string): FavoriteItem[] {
    const favorites = this.getFavorites();
    const updated = favorites.map((f) => (f.id === id ? { ...f, note } : f));
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(updated));
    } catch (e) {
      console.error('Failed to update favorite note', e);
    }
    return updated;
  },

  /** Puts a saved sign in one of the person's lists, or takes it out. */
  toggleInList(id: string, list: string): FavoriteItem[] {
    return this.changeLists((f) => {
      if (f.id !== id) return f.lists ?? [];
      const lists = f.lists ?? [];
      return lists.includes(list) ? lists.filter((l) => l !== list) : [...lists, list];
    });
  },

  /** Removes a list. The signs in it stay saved. */
  deleteList(list: string): FavoriteItem[] {
    return this.changeLists((f) => (f.lists ?? []).filter((l) => l !== list));
  },

  changeLists(listsFor: (item: FavoriteItem) => string[]): FavoriteItem[] {
    const updated = this.getFavorites().map((f) => ({ ...f, lists: listsFor(f) }));
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(updated));
    } catch (e) {
      console.error('Failed to update lists', e);
    }
    return updated;
  },

  exportFavoritesJson(): string {
    const favorites = this.getFavorites();
    return JSON.stringify(favorites, null, 2);
  },

  /** Adds the signs in a downloaded file to the saved list. Throws if it is not one. */
  importFavoritesJson(jsonStr: string): FavoriteItem[] {
    const parsed: unknown = JSON.parse(jsonStr);
    if (!Array.isArray(parsed)) throw new Error('Not a saved signs file');

    const incoming = parsed.filter(isFavoriteItem);
    if (parsed.length > 0 && incoming.length === 0) throw new Error('Not a saved signs file');

    const current = this.getFavorites();
    const known = new Set(current.map((f) => f.id));
    const merged = [
      ...current.map((f) => {
        const lists = incoming.find((i) => i.id === f.id)?.lists;
        return lists ? { ...f, lists: [...new Set([...(f.lists ?? []), ...lists])] } : f;
      }),
      ...incoming.filter((f) => !known.has(f.id)),
    ];
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(merged));
    return merged;
  },
};

function isFavoriteItem(value: unknown): value is FavoriteItem {
  if (typeof value !== 'object' || value === null) return false;
  const item = value as Record<string, unknown>;
  return (
    ['id', 'slug', 'word', 'category', 'image', 'savedAt'].every(
      (key) => typeof item[key] === 'string'
    ) &&
    (item.note === undefined || typeof item.note === 'string') &&
    (item.lists === undefined ||
      (Array.isArray(item.lists) && item.lists.every((l) => typeof l === 'string'))) &&
    // Only photos from this dictionary, never an address from outside.
    (item.image as string).startsWith('/data/dictionary/images/')
  );
}
