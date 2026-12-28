import React, { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Check, ListPlus } from 'lucide-react';
import { OfflineSave } from '../components/common/OfflineSave';
import { SaveButton } from '../components/common/SaveButton';
import { SignPhoto } from '../components/common/SignPhoto';
import { SignLink } from '../components/dictionary/SignLink';
import { Headword, SignTile } from '../components/dictionary/SignTile';
import { useDictionary } from '../context/DictionaryContext';
import { useFavorites } from '../context/FavoritesContext';
import { EVERYDAY } from '../data/everyday';
import { FavoriteItem } from '../types/dictionary';
import { signCount } from '../utils/text';
import { usePageTitle } from '../utils/usePageTitle';

const NAME_LIMIT = 30;
/** Below this many saved signs, the page still suggests a few. */
const FEW = 6;

const listsIn = (favorites: FavoriteItem[]): string[] =>
  [...new Set(favorites.flatMap((f) => f.lists ?? []))].sort((a, b) => a.localeCompare(b));

const FavoritesPage: React.FC = () => {
  usePageTitle('Saved signs');
  const { favorites, exportFavorites, importFavorites, toggleInList, deleteList } = useFavorites();
  const { getSign } = useDictionary();
  const [params, setParams] = useSearchParams();
  const fileRef = useRef<HTMLInputElement>(null);
  /** The list being filled, whether or not it holds a sign yet. */
  const [picking, setPicking] = useState<string | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const lists = listsIn(favorites);
  const wanted = params.get('list');
  const list = wanted && lists.includes(wanted) ? wanted : null;
  const shown = list ? favorites.filter((f) => f.lists?.includes(list)) : favorites;
  const starters =
    favorites.length < FEW
      ? EVERYDAY.map(getSign).filter((s) => s && !favorites.some((f) => f.id === s.id)).slice(0, 6)
      : [];

  const openList = (name: string | null) => {
    setDeleting(false);
    setParams(name ? { list: name } : {}, { replace: true });
  };

  const startList = (e: React.FormEvent) => {
    e.preventDefault();
    const typed = (naming ?? '').trim().replace(/\s+/g, ' ');
    if (!typed) return;
    // "clinic" and "Clinic" are the same list.
    setPicking(lists.find((l) => l.toLowerCase() === typed.toLowerCase()) ?? typed);
    setNaming(null);
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) importFavorites(await file.text());
  };

  const finishPicking = () => {
    openList(picking && lists.includes(picking) ? picking : null);
    setPicking(null);
  };

  return (
    <div className="wrap">
      <div className="page-head">
        <h1>Saved signs</h1>
        <p className="lede">
          {favorites.length > 0
            ? 'Your signs, lists and notes stay on this device.'
            : 'Tap the bookmark on any sign to keep it here. Your signs stay on this device.'}
        </p>
      </div>

      {favorites.length > 0 && picking === null && (
        <div className="lists">
          {lists.length > 0 && (
            <div className="topic-index" role="group" aria-label="Lists">
              <button type="button" aria-pressed={!list} onClick={() => openList(null)}>
                All <small>{favorites.length}</small>
              </button>
              {lists.map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={list === name}
                  onClick={() => openList(name)}
                >
                  {name} <small>{favorites.filter((f) => f.lists?.includes(name)).length}</small>
                </button>
              ))}
            </div>
          )}
          {naming !== null ? (
            <form className="row" onSubmit={startList}>
              <input
                className="field list-name"
                value={naming}
                maxLength={NAME_LIMIT}
                onChange={(e) => setNaming(e.target.value)}
                placeholder="Clinic, Class 1"
                aria-label="Name of the new list"
                autoComplete="off"
                autoFocus
              />
              <button type="submit" className="btn btn-solid" disabled={!naming.trim()}>
                Choose signs
              </button>
              <button type="button" className="btn" onClick={() => setNaming(null)}>
                Cancel
              </button>
            </form>
          ) : deleting && list ? (
            <div className="row" role="alert">
              <p>Delete the list “{list}”? Its signs stay saved.</p>
              <button
                type="button"
                className="btn btn-solid"
                onClick={() => {
                  deleteList(list);
                  openList(null);
                }}
              >
                Delete list
              </button>
              <button type="button" className="btn" onClick={() => setDeleting(false)}>
                Keep it
              </button>
            </div>
          ) : (
            <div className="row">
              {list ? (
                <>
                  <button type="button" className="btn" onClick={() => setPicking(list)}>
                    Change its signs
                  </button>
                  <button type="button" className="btn" onClick={() => setDeleting(true)}>
                    Delete list
                  </button>
                </>
              ) : (
                <button type="button" className="btn" onClick={() => setNaming('')}>
                  <ListPlus size={20} aria-hidden />
                  New list
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {picking !== null && (
        <div className="picking">
          <p role="status">
            <strong>{picking}</strong>:{' '}
            {signCount(favorites.filter((f) => f.lists?.includes(picking)).length)}. Tap signs to
            add or remove them.
          </p>
          <button type="button" className="btn btn-solid" onClick={finishPicking}>
            Done
          </button>
        </div>
      )}

      {picking !== null ? (
        <ul className="grid">
          {favorites.map((item) => {
            const chosen = item.lists?.includes(picking) ?? false;
            return (
              <li key={item.id} className="tile card">
                <button
                  type="button"
                  className="tile-link"
                  aria-pressed={chosen}
                  onClick={() => toggleInList(item.id, picking)}
                >
                  <SignPhoto sign={getSign(item.id) ?? item} alt="" />
                  <span className="caption">
                    <Headword word={item.word} />
                  </span>
                  <span className="pick" data-on={chosen || undefined}>
                    {chosen && <Check size={20} strokeWidth={3} aria-hidden />}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        shown.length > 0 && (
          <ul className="grid">
            {shown.map((item) => (
              <li key={item.id} className="tile card">
                <SignLink className="tile-link" slug={item.slug}>
                  <SignPhoto sign={getSign(item.id) ?? item} alt="" />
                  <span className="caption">
                    <span>
                      <Headword word={item.word} />
                      {item.note && (
                        <span className="small" style={{ display: 'block', marginTop: 6 }}>
                          {item.note}
                        </span>
                      )}
                    </span>
                  </span>
                </SignLink>
                <SaveButton sign={item} />
              </li>
            ))}
          </ul>
        )
      )}

      {picking === null && !list && starters.length > 0 && (
        <section style={{ paddingTop: favorites.length > 0 ? 56 : 0 }}>
          <div className="section-head">
            <h2>Good signs to start with</h2>
            <Link className="link" to="/dictionary">
              Open the dictionary
            </Link>
          </div>
          <ul className="grid">
            {starters.map((sign) => sign && <SignTile key={sign.id} sign={sign} />)}
          </ul>
        </section>
      )}

      <section className="section two">
        <div className="leaf leaf-lime on-lime">
          <h2>Learn without internet</h2>
          <p>
            Signs you have looked at already open offline. Save them all before you go somewhere
            without a connection.
          </p>
          <OfflineSave />
        </div>
        <div className="leaf leaf-end on-dark">
          <h2>Move to another device</h2>
          <p>Download your signs, lists and notes, then add the file on the other device.</p>
          <div className="row">
            <button
              type="button"
              className="btn btn-lime"
              onClick={exportFavorites}
              disabled={favorites.length === 0}
            >
              Download my signs
            </button>
            <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
              Add from a file
            </button>
            <input ref={fileRef} type="file" accept="application/json" hidden onChange={onFile} />
          </div>
        </div>
      </section>
    </div>
  );
};

export default FavoritesPage;
