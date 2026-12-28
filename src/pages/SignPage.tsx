import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Bookmark, Share2 } from 'lucide-react';
import { Fingerspell } from '../components/common/Fingerspell';
import { LoadState } from '../components/common/LoadState';
import { useSave } from '../components/common/SaveButton';
import { Headword, SignTile } from '../components/dictionary/SignTile';
import { ZoomPhoto } from '../components/dictionary/ZoomPhoto';
import { useDictionary } from '../context/DictionaryContext';
import { useFavorites } from '../context/FavoritesContext';
import { GSLSearchIndexItem } from '../types/dictionary';
import { isLongWord, sentenceCase } from '../utils/text';
import { usePageTitle } from '../utils/usePageTitle';

const SignPage: React.FC = () => {
  const { slug = '' } = useParams();
  const { getSign, isLoading, error } = useDictionary();
  const sign = getSign(slug);
  usePageTitle(sign ? `How to sign ${sign.word.toLowerCase()}` : undefined);

  if (isLoading || error) return <LoadState />;
  if (!sign) {
    return (
      <div className="wrap notice">
        <h1>This sign is not in the dictionary</h1>
        <p className="lede">The link may be old. Search for the word instead.</p>
        <Link className="btn btn-solid" to="/dictionary">
          Open the dictionary
        </Link>
      </div>
    );
  }
  return <SignDetail key={sign.id} sign={sign} />;
};

const SignDetail: React.FC<{ sign: GSLSearchIndexItem }> = ({ sign }) => {
  const { searchIndex } = useDictionary();
  const { showToast } = useFavorites();
  const { saved, toggle } = useSave(sign);
  const navigate = useNavigate();

  const { related, previous, next } = useMemo(() => {
    const ordered = [...searchIndex].sort((a, b) => a.primaryWord.localeCompare(b.primaryWord));
    const at = ordered.findIndex((s) => s.id === sign.id);
    const topic = searchIndex.filter((s) => s.categorySlug === sign.categorySlug);
    const here = topic.findIndex((s) => s.id === sign.id);
    // The book keeps related signs together, so its neighbours come first.
    const start = Math.max(0, Math.min(here - 3, topic.length - 7));
    return {
      related: topic.slice(start, start + 7).filter((s) => s.id !== sign.id),
      previous: ordered[at - 1],
      next: ordered[at + 1],
    };
  }, [searchIndex, sign]);

  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: `How to sign ${sign.word.toLowerCase()}`, url });
      } else {
        await navigator.clipboard.writeText(url);
        showToast('Link copied');
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        showToast('Could not share. Copy the address from your browser.', 'error');
      }
    }
  };

  const synonyms = sign.synonyms.filter((s) => s.toUpperCase() !== sign.primaryWord);
  const spelled = sign.primaryWord.replace(/[^A-Z ]/gi, '');

  return (
    <div className="wrap">
      <article className="sign">
        <div className="sign-photo raised" data-sign={sign.slug}>
          <ZoomPhoto
            sign={sign}
            onPrevious={previous && (() => navigate(`/dictionary/${previous.slug}`))}
            onNext={next && (() => navigate(`/dictionary/${next.slug}`))}
          />
        </div>

        <div className="sign-body">
          <h1 data-long={isLongWord(sign.word) || undefined}>{sign.word}</h1>
          <p className="how">{sign.definition}</p>

          <div className="row no-print">
            <button type="button" className="btn btn-solid" aria-pressed={saved} onClick={toggle}>
              <Bookmark size={20} aria-hidden fill={saved ? 'currentColor' : 'none'} />
              {saved ? 'Saved' : 'Save'}
            </button>
            <button type="button" className="btn" onClick={share}>
              <Share2 size={20} aria-hidden />
              Share
            </button>
          </div>

          <SignNote sign={sign} />

          <dl className="facts">
            <dt>Topic</dt>
            <dd>
              <Link className="link" to={`/dictionary?category=${sign.categorySlug}`}>
                {sentenceCase(sign.category)}
              </Link>
            </dd>
            {synonyms.length > 0 && (
              <>
                <dt>Also means</dt>
                <dd>{synonyms.map((s) => s.toLowerCase()).join(', ')}</dd>
              </>
            )}
            <dt>In the book</dt>
            <dd>Page {sign.bookPage}</dd>
          </dl>

          {spelled.length > 0 && spelled.length <= 16 && (
            <div>
              <h2 style={{ fontSize: 20, marginBottom: 14 }}>Spelled by hand</h2>
              <Fingerspell text={spelled} maxHeight={110} />
            </div>
          )}
        </div>
      </article>

      <nav className="pager" aria-label="Neighbouring signs">
        {previous ? (
          <Link to={`/dictionary/${previous.slug}`}>
            <ArrowLeft size={20} aria-hidden />
            <span className="sr-only">Previous: </span>
            <Headword word={previous.primaryWord} />
          </Link>
        ) : (
          <span />
        )}
        {next && (
          <Link to={`/dictionary/${next.slug}`} style={{ textAlign: 'right' }}>
            <span className="sr-only">Next: </span>
            <Headword word={next.primaryWord} />
            <ArrowRight size={20} aria-hidden />
          </Link>
        )}
      </nav>

      {related.length > 0 && (
        <section style={{ paddingBlock: '40px 80px' }}>
          <div className="section-head">
            <h2>Learn these next</h2>
            <Link className="link" to={`/dictionary?category=${sign.categorySlug}`}>
              All {sentenceCase(sign.category).toLowerCase()} signs
            </Link>
          </div>
          <ul className="grid">
            {related.map((item) => (
              <SignTile key={item.id} sign={item} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};

const SignNote: React.FC<{ sign: GSLSearchIndexItem }> = ({ sign }) => {
  const { favorites, isFavorite, toggleFavorite, updateNote } = useFavorites();
  const stored = favorites.find((f) => f.id === sign.id)?.note ?? '';
  const [draft, setDraft] = useState<string | null>(null);

  useEffect(() => setDraft(null), [stored]);

  const save = () => {
    // A note lives on a saved sign, so writing one saves the sign too.
    if (!isFavorite(sign.id)) {
      toggleFavorite({
        id: sign.id,
        slug: sign.slug,
        word: sign.word,
        category: sign.category,
        image: sign.image,
      });
    }
    updateNote(sign.id, (draft ?? '').trim());
    setDraft(null);
  };

  if (draft !== null) {
    return (
      <div>
        <label htmlFor="note">Your note</label>
        <textarea
          id="note"
          className="field"
          rows={3}
          value={draft}
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          style={{ marginBlock: '6px 12px' }}
        />
        <div className="row">
          <button type="button" className="btn btn-solid btn-small" onClick={save}>
            Save note
          </button>
          <button type="button" className="btn btn-small" onClick={() => setDraft(null)}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      {stored && <p className="note">{stored}</p>}
      <button
        type="button"
        className="link no-print"
        style={{ minHeight: 44 }}
        onClick={() => setDraft(stored)}
      >
        {stored ? 'Edit your note' : 'Add a note to remember it'}
      </button>
    </div>
  );
};

export default SignPage;
