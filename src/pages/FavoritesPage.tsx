import React, { useRef } from 'react';
import { Link } from 'react-router-dom';
import { OfflineSave } from '../components/common/OfflineSave';
import { SaveButton } from '../components/common/SaveButton';
import { SignPhoto } from '../components/common/SignPhoto';
import { Headword } from '../components/dictionary/SignTile';
import { useDictionary } from '../context/DictionaryContext';
import { useFavorites } from '../context/FavoritesContext';
import { usePageTitle } from '../utils/usePageTitle';

const FavoritesPage: React.FC = () => {
  usePageTitle('Saved signs');
  const { favorites, exportFavorites, importFavorites } = useFavorites();
  const { getSign } = useDictionary();
  const fileRef = useRef<HTMLInputElement>(null);

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) importFavorites(await file.text());
  };

  return (
    <div className="wrap">
      <div className="page-head">
        <h1>Saved signs</h1>
        <p className="lede">
          {favorites.length > 0
            ? 'Your list and notes stay on this device.'
            : 'Tap the bookmark on any sign to keep it here. Your list stays on this device.'}
        </p>
      </div>

      {favorites.length > 0 ? (
        <ul className="grid">
          {favorites.map((item) => (
            <li key={item.id} className="tile card">
              <Link className="tile-link" to={`/dictionary/${item.slug}`}>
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
              </Link>
              <SaveButton sign={item} />
            </li>
          ))}
        </ul>
      ) : (
        <Link className="btn btn-solid" to="/dictionary">
          Find signs to save
        </Link>
      )}

      <section className="section two text-columns">
        <div>
          <h2>Learn without internet</h2>
          <p>
            Signs you have looked at already open offline. Save them all before you go somewhere
            without a connection.
          </p>
          <OfflineSave />
        </div>
        <div>
          <h2>Move your list</h2>
          <p>Download your saved signs and notes, then add the file on another phone or computer.</p>
          <div className="row">
            <button
              type="button"
              className="btn"
              onClick={exportFavorites}
              disabled={favorites.length === 0}
            >
              Download my list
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
