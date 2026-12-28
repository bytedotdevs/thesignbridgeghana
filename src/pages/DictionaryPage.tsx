import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { LayoutGrid, List, Search } from 'lucide-react';
import { LoadState } from '../components/common/LoadState';
import { SignRow, SignTile } from '../components/dictionary/SignTile';
import { useDictionary } from '../context/DictionaryContext';
import { EVERYDAY } from '../data/everyday';
import { searchService } from '../services/searchService';
import { GSLSearchIndexItem, SortOption, ViewMode } from '../types/dictionary';
import { sentenceCase, signCount } from '../utils/text';
import { usePageTitle } from '../utils/usePageTitle';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const PAGE = 60;

/** Words come first, then the few entries that start with a number. */
const byWord = (a: GSLSearchIndexItem, b: GSLSearchIndexItem) =>
  Number(/^\d/.test(a.primaryWord)) - Number(/^\d/.test(b.primaryWord)) ||
  a.primaryWord.localeCompare(b.primaryWord);

const SORTS: Record<Exclude<SortOption, 'relevance'>, typeof byWord> = {
  'alphabetical-asc': byWord,
  'alphabetical-desc': (a, b) => byWord(b, a),
  'page-asc': (a, b) => a.bookPage - b.bookPage,
  category: (a, b) => a.category.localeCompare(b.category) || byWord(a, b),
};

const DictionaryPage: React.FC = () => {
  const { searchIndex, categories, manifest, getSign, isLoading, error } = useDictionary();
  const [params, setParams] = useSearchParams();
  const [view, setView] = useState<ViewMode>('grid');
  const [shown, setShown] = useState(PAGE);
  const moreRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // The address holds the filters, so a search can be shared and Back works.
  const query = params.get('q') ?? '';
  const category = params.get('category') ?? '';
  const letter = (params.get('letter') ?? '').toUpperCase();
  const defaultSort: SortOption = query ? 'relevance' : 'alphabetical-asc';
  const requested = params.get('sort');
  const sort: SortOption = requested && requested in SORTS ? (requested as SortOption) : defaultSort;

  const setFilter = (name: string, value: string, replace = false) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(name, value);
        else next.delete(name);
        return next;
      },
      { replace, preventScrollReset: true }
    );

  const deferredQuery = useDeferredValue(query);
  const results = useMemo(() => {
    if (!searchIndex.length) return [];
    const found = searchService.search(deferredQuery, {
      categorySlug: category || undefined,
      letter: letter || undefined,
    });
    return sort === 'relevance' ? found : [...found].sort(SORTS[sort]);
  }, [searchIndex, deferredQuery, category, letter, sort]);

  const topic = categories.find((c) => c.slug === category);
  usePageTitle(topic ? `${sentenceCase(topic.name)} signs` : 'Dictionary');

  useEffect(() => setShown(PAGE), [deferredQuery, category, letter, sort]);

  // Load the next rows just before the reader reaches the end.
  useEffect(() => {
    const el = moreRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => entries[0].isIntersecting && setShown((n) => n + PAGE),
      { rootMargin: '900px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [shown, results]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement as HTMLElement | null)?.tagName ?? '';
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (isLoading || error) return <LoadState />;

  const visible = results.slice(0, shown);
  const filtered = Boolean(query || category || letter);
  const welcoming = !filtered && sort === defaultSort && view === 'grid';

  return (
    <>
      <div className="wrap page-head">
        <h1>{topic ? sentenceCase(topic.name) : 'Dictionary'}</h1>
      </div>

      <div className="toolbar">
        <div className="wrap">
          <div className="toolbar-row">
            <div className="search">
              <Search size={20} aria-hidden />
              <input
                ref={inputRef}
                className="field"
                type="search"
                value={query}
                onChange={(e) => setFilter('q', e.target.value, true)}
                placeholder="Search a word or a movement"
                aria-label="Search the dictionary"
                autoComplete="off"
              />
            </div>
            <select
              className="field"
              aria-label="Topic"
              value={category}
              onChange={(e) => setFilter('category', e.target.value)}
            >
              <option value="">All topics</option>
              {categories.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {sentenceCase(c.name)} ({c.count})
                </option>
              ))}
            </select>
            <select
              className="field"
              aria-label="Order"
              value={sort}
              onChange={(e) =>
                setFilter('sort', e.target.value === defaultSort ? '' : e.target.value)
              }
            >
              {query && <option value="relevance">Best match</option>}
              <option value="alphabetical-asc">A to Z</option>
              <option value="alphabetical-desc">Z to A</option>
              <option value="page-asc">Book order</option>
              <option value="category">By topic</option>
            </select>
            <div className="view-toggle" role="group" aria-label="View">
              <button
                type="button"
                className="btn"
                aria-pressed={view === 'grid'}
                aria-label="Photos"
                onClick={() => setView('grid')}
              >
                <LayoutGrid size={20} aria-hidden />
              </button>
              <button
                type="button"
                className="btn"
                aria-pressed={view === 'list'}
                aria-label="List with descriptions"
                onClick={() => setView('list')}
              >
                <List size={20} aria-hidden />
              </button>
            </div>
          </div>
          <div className="letters" role="group" aria-label="First letter">
            {LETTERS.map((l) => (
              <button
                key={l}
                type="button"
                aria-pressed={letter === l}
                aria-label={`${l}, ${signCount(manifest?.letterCounts[l] ?? 0)}`}
                onClick={() => setFilter('letter', letter === l ? '' : l)}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="wrap" style={{ paddingBottom: 72 }}>
        {welcoming && (
          <section style={{ paddingBlock: '28px 24px' }}>
            <h2 style={{ marginBottom: 20 }}>Everyday signs</h2>
            <ul className="grid swipe">
              {EVERYDAY.map((slug) => {
                const item = getSign(slug);
                return item ? <SignTile key={slug} sign={item} /> : null;
              })}
            </ul>
          </section>
        )}
        {welcoming && <h2>All signs, A to Z</h2>}
        <div className="result-line">
          <p role="status">{signCount(results.length)}</p>
          {filtered && (
            <button type="button" className="link" onClick={() => setParams({})}>
              Clear filters
            </button>
          )}
        </div>

        {results.length === 0 ? (
          <div className="notice" style={{ paddingTop: 24 }}>
            <h2>No sign found{query && ` for “${query}”`}</h2>
            <p className="lede">
              Try a simpler word, or clear the filters. Names and new words are usually spelled by
              hand.
            </p>
            <Link className="btn btn-solid" to={`/alphabet?word=${encodeURIComponent(query)}`}>
              Spell it by hand
            </Link>
          </div>
        ) : view === 'grid' ? (
          <ul className="grid">
            {visible.map((sign) => (
              <SignTile key={sign.id} sign={sign} />
            ))}
          </ul>
        ) : (
          <ul className="sign-rows">
            {visible.map((sign) => (
              <SignRow key={sign.id} sign={sign} />
            ))}
          </ul>
        )}

        {shown < results.length && (
          <div className="more" ref={moreRef}>
            <button type="button" className="btn" onClick={() => setShown((n) => n + PAGE)}>
              Show more signs
            </button>
          </div>
        )}
      </div>
    </>
  );
};

export default DictionaryPage;
