import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  GSLSearchIndexItem,
  GSLCategory,
  GSLDeafSchool,
  GSLManifest,
} from '../types/dictionary';
import { dictionaryService } from '../services/dictionaryService';
import { searchService } from '../services/searchService';

interface DictionaryContextType {
  manifest: GSLManifest | null;
  categories: GSLCategory[];
  schools: GSLDeafSchool[];
  searchIndex: GSLSearchIndexItem[];
  getSign: (slugOrId: string) => GSLSearchIndexItem | undefined;
  isLoading: boolean;
  error: string | null;
  reload: () => void;
}

const DictionaryContext = createContext<DictionaryContextType | undefined>(undefined);

export const DictionaryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [manifest, setManifest] = useState<GSLManifest | null>(null);
  const [categories, setCategories] = useState<GSLCategory[]>([]);
  const [schools, setSchools] = useState<GSLDeafSchool[]>([]);
  const [searchIndex, setSearchIndex] = useState<GSLSearchIndexItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setError(null);

    Promise.all([
      dictionaryService.getManifest(),
      dictionaryService.getSearchIndex(),
      dictionaryService.getCategories(),
      dictionaryService.getDeafSchools(),
    ])
      .then(([manifestData, indexData, categoriesData, schoolsData]) => {
        if (cancelled) return;
        searchService.init(indexData);
        setManifest(manifestData);
        setSearchIndex(indexData);
        setCategories(categoriesData);
        setSchools(schoolsData);
      })
      .catch((err: Error) => {
        if (cancelled) return;
        console.error('Error loading dictionary data:', err);
        setError('The dictionary did not load. Check your connection, then try again.');
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const value = useMemo<DictionaryContextType>(() => {
    const lookup = new Map<string, GSLSearchIndexItem>();
    searchIndex.forEach((item) => {
      lookup.set(item.id, item);
      lookup.set(item.slug, item);
    });
    return {
      manifest,
      categories,
      schools,
      searchIndex,
      getSign: (key) => lookup.get(key),
      isLoading,
      error,
      reload: () => setAttempt((n) => n + 1),
    };
  }, [manifest, categories, schools, searchIndex, isLoading, error]);

  return <DictionaryContext.Provider value={value}>{children}</DictionaryContext.Provider>;
};

export const useDictionary = () => {
  const context = useContext(DictionaryContext);
  if (!context) {
    throw new Error('useDictionary must be used within a DictionaryProvider');
  }
  return context;
};
