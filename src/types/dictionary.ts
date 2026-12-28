export interface GSLSearchIndexItem {
  id: string;
  slug: string;
  word: string;
  primaryWord: string;
  normalizedWord: string;
  letter: string;
  category: string;
  categorySlug: string;
  definition: string;
  image: string;
  bookPage: number;
  synonyms: string[];
  /** Where the square photo sits in the scan: [x, y, width, height], 0 to 1. */
  frame?: [number, number, number, number];
}

export interface GSLCategory {
  name: string;
  slug: string;
  count: number;
  icon: string;
  sampleWords: string[];
  pageRange: string;
}

export interface GSLDeafSchool {
  id: string;
  name: string;
  location: string;
  region: string;
  type: string;
  details: string;
  sourcePage: number;
}

export interface GSLManifest {
  name: string;
  edition: string;
  publisher: string;
  version: string;
  generatedAt: string;
  totalEntries: number;
  totalCategories: number;
  totalDeafSchools: number;
  specialPlates: string[];
  letterCounts: Record<string, number>;
}

export interface FavoriteItem {
  id: string;
  slug: string;
  word: string;
  category: string;
  image: string;
  savedAt: string;
  note?: string;
  /** Names of the person's own lists that hold this sign. */
  lists?: string[];
}

export type ViewMode = 'grid' | 'list';
export type SortOption = 'relevance' | 'alphabetical-asc' | 'alphabetical-desc' | 'page-asc' | 'category';
