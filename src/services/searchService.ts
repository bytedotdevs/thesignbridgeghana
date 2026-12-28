import MiniSearch from 'minisearch';
import { GSLSearchIndexItem } from '../types/dictionary';

export interface SearchOptions {
  categorySlug?: string;
  letter?: string;
  limit?: number;
}

class SearchService {
  private miniSearch: MiniSearch<GSLSearchIndexItem> | null = null;
  private items: GSLSearchIndexItem[] = [];
  private byId = new Map<string, GSLSearchIndexItem>();

  init(items: GSLSearchIndexItem[]) {
    this.items = items;
    this.miniSearch = null;
  }

  /** Built on the first search, so it never delays the first paint. */
  private getIndex(): MiniSearch<GSLSearchIndexItem> {
    if (!this.miniSearch) {
      this.miniSearch = new MiniSearch<GSLSearchIndexItem>({
        fields: ['primaryWord', 'word', 'synonyms', 'definition', 'category'],
        storeFields: ['letter', 'categorySlug'],
        searchOptions: {
          boost: { primaryWord: 3, word: 2.5, synonyms: 2, category: 1.2 },
          prefix: true,
          fuzzy: 0.2,
        },
      });
      this.miniSearch.addAll(this.items);
      this.byId = new Map(this.items.map((item) => [item.id, item]));
    }
    return this.miniSearch;
  }

  search(query: string, options: SearchOptions = {}): GSLSearchIndexItem[] {
    const trimmed = query.trim();

    // If query is empty, return filtered by category / letter
    if (!trimmed) {
      let filtered = [...this.items];
      if (options.categorySlug) {
        filtered = filtered.filter((i) => i.categorySlug === options.categorySlug);
      }
      if (options.letter) {
        filtered = filtered.filter((i) => i.letter.toUpperCase() === options.letter?.toUpperCase());
      }
      return options.limit ? filtered.slice(0, options.limit) : filtered;
    }

    // MiniSearch query
    const searchResults = this.getIndex().search(trimmed, {
      filter: (result) => {
        if (options.categorySlug && result.categorySlug !== options.categorySlug) {
          return false;
        }
        if (options.letter && result.letter.toUpperCase() !== options.letter.toUpperCase()) {
          return false;
        }
        return true;
      },
    });

    const matched = searchResults
      .map((r) => this.byId.get(r.id))
      .filter((item): item is GSLSearchIndexItem => Boolean(item));

    // Boost exact matches to the top
    const exact = matched.filter(
      (m) =>
        m.normalizedWord === trimmed.toLowerCase() ||
        m.word.toLowerCase() === trimmed.toLowerCase() ||
        m.synonyms.some((s) => s.toLowerCase() === trimmed.toLowerCase())
    );
    const nonExact = matched.filter(
      (m) =>
        m.normalizedWord !== trimmed.toLowerCase() &&
        m.word.toLowerCase() !== trimmed.toLowerCase() &&
        !m.synonyms.some((s) => s.toLowerCase() === trimmed.toLowerCase())
    );

    const ordered = [...exact, ...nonExact];
    return options.limit ? ordered.slice(0, options.limit) : ordered;
  }
}

export const searchService = new SearchService();
