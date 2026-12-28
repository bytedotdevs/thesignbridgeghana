import React from 'react';
import { Bookmark } from 'lucide-react';
import { useFavorites } from '../../context/FavoritesContext';
import { GSLSearchIndexItem } from '../../types/dictionary';

type Saveable = Pick<GSLSearchIndexItem, 'id' | 'slug' | 'word' | 'category' | 'image'>;

export const useSave = (sign: Saveable) => {
  const { isFavorite, toggleFavorite } = useFavorites();
  return {
    saved: isFavorite(sign.id),
    toggle: () =>
      toggleFavorite({
        id: sign.id,
        slug: sign.slug,
        word: sign.word,
        category: sign.category,
        image: sign.image,
      }),
  };
};

export const SaveButton: React.FC<{ sign: Saveable }> = ({ sign }) => {
  const { saved, toggle } = useSave(sign);
  return (
    <button
      type="button"
      className="icon-btn save"
      aria-pressed={saved}
      aria-label={`Save ${sign.word.toLowerCase()}`}
      onClick={toggle}
    >
      <Bookmark size={22} strokeWidth={2.25} aria-hidden />
    </button>
  );
};
