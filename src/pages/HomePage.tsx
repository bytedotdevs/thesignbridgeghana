import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Camera, Pencil, Search } from 'lucide-react';
import { Fingerspell, handSize, handSrc } from '../components/common/Fingerspell';
import { Ribbon } from '../components/common/Ribbon';
import { SignPhoto } from '../components/common/SignPhoto';
import { Headword, SignRow } from '../components/dictionary/SignTile';
import { useDictionary } from '../context/DictionaryContext';
import { searchService } from '../services/searchService';
import { GSLSearchIndexItem } from '../types/dictionary';
import { sentenceCase } from '../utils/text';
import { usePageTitle } from '../utils/usePageTitle';

/** "Akwaaba" is Twi for welcome, so the opening photo is the sign for welcome. */
const OPENING_WORD = 'Akwaaba';
const OPENING_SIGN = 'welcome';

const [waveWidth, waveHeight] = handSize('5');

const EVERYDAY = ['help', 'thankyou', 'school', 'water', 'family', 'hospital'];

const nameParts = (item: GSLSearchIndexItem): string[] =>
  [item.word, item.primaryWord, ...item.synonyms]
    .flatMap((w) => w.split('/'))
    .map((w) => w.trim().toLowerCase());

export const HomePage: React.FC = () => {
  usePageTitle();
  const { searchIndex, categories, getSign, manifest } = useDictionary();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const query = useDeferredValue(text.trim());
  const inputRef = useRef<HTMLInputElement>(null);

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

  const matches = useMemo(() => {
    if (!query || !searchIndex.length) return [];
    // Only names that start with what was typed. A loose match would show
    // someone the wrong sign for their word.
    const q = query.toLowerCase();
    return searchService
      .search(query)
      .filter((item) => nameParts(item).some((name) => name.startsWith(q)))
      .slice(0, 5);
  }, [query, searchIndex]);

  const sign = query ? matches[0] : getSign(OPENING_SIGN);
  const total = manifest?.totalEntries ?? 1514;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const typed = text.trim();
    if (!typed) navigate('/dictionary');
    else if (matches[0] && nameParts(matches[0]).includes(typed.toLowerCase()))
      navigate(`/dictionary/${matches[0].slug}`);
    else navigate(`/dictionary?q=${encodeURIComponent(typed)}`);
  };

  return (
    <>
      <section className="home-top ribbon-host">
        <Ribbon />
        <div className="wrap home-grid">
          <div className="greeting">
            <div>
              <h1>Akwaaba</h1>
              <p className="lede">What do you want to sign today?</p>
            </div>
            <span className="wave">
              <img src={handSrc('5')} alt="" width={waveWidth} height={waveHeight} />
            </span>
          </div>

          <div className="doors">
            <Link className="leaf" to="/translate">
              <span className="door-head">
                <h2>Words to sign</h2>
                <span className="disc">
                  <Pencil size={22} aria-hidden />
                </span>
              </span>
              <p>Type or speak, and watch it signed.</p>
            </Link>
            <Link className="leaf leaf-end" to="/translate?mode=camera">
              <span className="door-head">
                <h2>Sign to words</h2>
                <span className="disc">
                  <Camera size={22} aria-hidden />
                </span>
              </span>
              <p>Sign to your camera, and get a best guess.</p>
            </Link>
          </div>

          <form className="ask" role="search" onSubmit={submit}>
            <label htmlFor="ask">Look up a word</label>
            <div className="search">
              <Search size={22} aria-hidden />
              <input
                id="ask"
                ref={inputRef}
                className="field"
                type="search"
                value={text}
                maxLength={18}
                onChange={(e) => setText(e.target.value)}
                placeholder="School, water, your name"
                autoComplete="off"
                enterKeyHint="search"
              />
            </div>
            <div className="word-links">
              {matches.slice(1).map((item) => (
                <Link key={item.id} className="link" to={`/dictionary/${item.slug}`}>
                  {sentenceCase(item.primaryWord)}
                </Link>
              ))}
            </div>
          </form>

          <div className="answer card">
            <div className="answer-top" aria-live="polite">
              {sign ? (
                <>
                  <SignPhoto sign={sign} eager />
                  <div className="answer-text">
                    <Link to={`/dictionary/${sign.slug}`}>
                      <Headword word={sign.word} />
                    </Link>
                    <p>{sign.definition}</p>
                  </div>
                </>
              ) : query && searchIndex.length > 0 ? (
                <div className="answer-text answer-none">
                  <h3>No sign for this word in the book</h3>
                  <p>Spell it with your hand, one letter at a time.</p>
                </div>
              ) : (
                <span className="photo" />
              )}
            </div>
            <div className="hero-stage">
              <Fingerspell
                text={text.trim() || OPENING_WORD}
                stagger={text ? 0 : 90}
                maxHeight={sign ? 150 : 260}
              />
            </div>
          </div>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 24 }}>
        <div className="wrap">
          <div className="section-head">
            <h2>Everyday signs</h2>
            <Link className="link" to="/dictionary">
              See all {total.toLocaleString('en-GH')}
            </Link>
          </div>
          <ul className="sign-rows">
            {EVERYDAY.map((slug) => {
              const item = getSign(slug);
              return item ? <SignRow key={slug} sign={item} /> : null;
            })}
          </ul>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="wrap">
          <div className="section-head">
            <h2>Topics</h2>
          </div>
          <ul className="topic-index">
            {categories.map((cat) => (
              <li key={cat.slug}>
                <Link to={`/dictionary?category=${cat.slug}`}>
                  {sentenceCase(cat.name)}
                  <small>
                    <span className="sr-only">, </span>
                    {cat.count}
                    <span className="sr-only"> signs</span>
                  </small>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="wrap two">
          <div className="leaf leaf-lime on-lime">
            <h2>Learn to spell your name</h2>
            <p className="lede">
              Names and new words are spelled by hand. Learn all 26 letters from the dictionary’s
              own photos.
            </p>
            <Link className="btn btn-solid" to="/alphabet">
              Learn the alphabet
            </Link>
          </div>
          <div className="leaf leaf-end on-dark">
            <h2>Deaf schools in Ghana</h2>
            <p className="lede">
              The first opened at Mampong-Akuapem in 1957. Find the nine schools listed in the
              dictionary, by town and region.
            </p>
            <Link className="btn btn-lime" to="/schools">
              Find a school
            </Link>
          </div>
        </div>
      </section>
    </>
  );
};
