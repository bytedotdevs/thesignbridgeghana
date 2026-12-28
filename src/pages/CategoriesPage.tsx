import React, { useDeferredValue, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { LoadState } from '../components/common/LoadState';
import { SignPhoto } from '../components/common/SignPhoto';
import { SignLink } from '../components/dictionary/SignLink';
import { useDictionary } from '../context/DictionaryContext';
import { searchService } from '../services/searchService';
import { GSLCategory, GSLSearchIndexItem } from '../types/dictionary';
import { sentenceCase, signCount } from '../utils/text';
import { usePageTitle } from '../utils/usePageTitle';

const WORDS_SHOWN = 4;

interface Topic extends GSLCategory {
  signs: GSLSearchIndexItem[];
}

interface Found {
  topic: Topic;
  matches: GSLSearchIndexItem[];
}

/** True when any word in the text starts with the query. */
const startsAWord = (text: string, query: string): boolean =>
  ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')}`.includes(` ${query}`);

const findTopics = (topics: Topic[], text: string): { found: Found[]; close: boolean } => {
  const query = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  if (!query) return { found: topics.map((topic) => ({ topic, matches: [] })), close: false };

  const scored = topics
    .map((topic) => {
      const matches = topic.signs.filter((sign) =>
        [sign.word, ...sign.synonyms].some((word) => startsAWord(word, query))
      );
      const exact = matches.filter((sign) => sign.normalizedWord === query);
      const named = startsAWord(topic.name, query);
      return {
        topic,
        named,
        matches: [...exact, ...matches.filter((sign) => !exact.includes(sign))],
        score: (named ? 1000 : 0) + exact.length * 100 + matches.length,
      };
    })
    .filter(({ named, matches }) => named || matches.length > 0)
    .sort((a, b) => b.score - a.score);
  if (scored.length > 0) return { found: scored, close: false };

  // Nothing starts with it, so allow for a spelling slip.
  const near = searchService.search(query, { limit: 12 });
  const slugs = [...new Set(near.map((sign) => sign.categorySlug))];
  return {
    found: slugs.flatMap((slug) => {
      const topic = topics.find((t) => t.slug === slug);
      return topic ? [{ topic, matches: near.filter((s) => s.categorySlug === slug) }] : [];
    }),
    close: true,
  };
};

const TopicCard: React.FC<Found & { query: string }> = ({ topic, matches, query }) => (
  <li className="topic-card">
    <div className="topic-photos">
      {[...matches, ...topic.signs.filter((s) => !matches.includes(s))].slice(0, 3).map((sign) => (
        <SignPhoto key={sign.id} sign={sign} alt="" />
      ))}
    </div>
    <div className="topic-body">
      <h2>
        <Link className="tile-link" to={`/dictionary?category=${topic.slug}`}>
          {sentenceCase(topic.name)}
        </Link>
      </h2>
      {matches.length > 0 ? (
        <div className="topic-matches">
          {matches.slice(0, WORDS_SHOWN).map((sign) => (
            <SignLink key={sign.id} className="chip" slug={sign.slug}>
              {sentenceCase(sign.primaryWord)}
            </SignLink>
          ))}
          {matches.length > WORDS_SHOWN && (
            <Link
              className="chip"
              to={`/dictionary?category=${topic.slug}&q=${encodeURIComponent(query)}`}
            >
              {matches.length - WORDS_SHOWN} more
            </Link>
          )}
        </div>
      ) : (
        <p className="small">
          {topic.signs
            .slice(0, 3)
            .map((sign) => sentenceCase(sign.primaryWord))
            .join(', ')}
        </p>
      )}
      <p className="topic-count">{signCount(topic.count)}</p>
    </div>
  </li>
);

const CategoriesPage: React.FC = () => {
  usePageTitle('Topics');
  const { categories, searchIndex, isLoading, error } = useDictionary();
  const [params, setParams] = useSearchParams();
  const text = params.get('q') ?? '';
  const query = useDeferredValue(text).trim();

  const topics = useMemo<Topic[]>(
    () =>
      categories.map((category) => ({
        ...category,
        signs: searchIndex.filter((sign) => sign.categorySlug === category.slug),
      })),
    [categories, searchIndex]
  );
  const { found, close } = useMemo(() => findTopics(topics, query), [topics, query]);

  if (isLoading || error) return <LoadState />;

  let summary = `${topics.length} topics`;
  if (query && found.length === 0) summary = `Nothing found for “${query}”`;
  else if (close) summary = `Nothing starts with “${query}”. These are the closest.`;
  else if (query) summary = `${found.length} ${found.length === 1 ? 'topic' : 'topics'} for “${query}”`;

  return (
    <div className="wrap">
      <div className="page-head topics-head">
        <h1>Topics</h1>
        <div className="search">
          <Search size={22} aria-hidden />
          <input
            className="field"
            type="search"
            value={text}
            onChange={(e) => setParams(e.target.value ? { q: e.target.value } : {}, { replace: true })}
            placeholder="Find a topic or a word"
            aria-label="Find a topic, or the topic a word is in"
            autoComplete="off"
          />
        </div>
        <p className="small" role="status">
          {summary}
        </p>
      </div>
      {found.length > 0 ? (
        <ul className="topics">
          {found.map(({ topic, matches }) => (
            <TopicCard key={topic.slug} topic={topic} matches={matches} query={query} />
          ))}
        </ul>
      ) : (
        <div className="notice" style={{ paddingBottom: 80 }}>
          <p className="lede">Try a simpler word. Names and new words are usually spelled by hand.</p>
          <Link className="btn btn-solid" to={`/alphabet?word=${encodeURIComponent(query)}`}>
            Spell it by hand
          </Link>
        </div>
      )}
    </div>
  );
};

export default CategoriesPage;
