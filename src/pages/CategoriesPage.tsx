import React from 'react';
import { Link } from 'react-router-dom';
import { LoadState } from '../components/common/LoadState';
import { SignPhoto } from '../components/common/SignPhoto';
import { useDictionary } from '../context/DictionaryContext';
import { sentenceCase, signCount } from '../utils/text';
import { usePageTitle } from '../utils/usePageTitle';

const CategoriesPage: React.FC = () => {
  usePageTitle('Topics');
  const { categories, searchIndex, isLoading, error } = useDictionary();
  if (isLoading || error) return <LoadState />;

  return (
    <div className="wrap">
      <div className="page-head">
        <h1>Topics</h1>
        <p className="lede">The dictionary’s {categories.length} chapters. Pick one to learn its signs together.</p>
      </div>
      <ul className="grid" style={{ marginBottom: 80 }}>
        {categories.map((cat) => {
          const cover = searchIndex.find((s) => s.categorySlug === cat.slug);
          return (
            <li key={cat.slug} className="tile card">
              <Link className="tile-link" to={`/dictionary?category=${cat.slug}`}>
                {cover && <SignPhoto sign={cover} alt="" />}
                <span className="caption caption-plain">
                  <span className="headword" data-long={cat.name.length > 13 || undefined}>
                    {sentenceCase(cat.name)}
                  </span>
                  <span className="small" aria-label={signCount(cat.count)}>
                    {cat.count}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default CategoriesPage;
