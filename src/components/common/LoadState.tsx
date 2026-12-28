import React from 'react';
import { useDictionary } from '../../context/DictionaryContext';

/** Holds a full screen, so the footer does not jump when the page arrives. */
export const PagePlaceholder: React.FC = () => (
  <div className="wrap placeholder" role="status">
    <span className="sr-only">Loading</span>
    <div className="page-head">
      <div className="bar" />
    </div>
    <div className="grid" aria-hidden>
      {Array.from({ length: 12 }, (_, i) => (
        <span key={i} />
      ))}
    </div>
  </div>
);

/** What to show while the dictionary data loads, or when it could not. */
export const LoadState: React.FC = () => {
  const { error, reload } = useDictionary();
  if (!error) return <PagePlaceholder />;
  return (
    <div className="wrap notice" role="status">
      <h2>The dictionary did not load</h2>
      <p>Check your connection, then try again.</p>
      <button type="button" className="btn btn-solid" onClick={reload}>
        Try again
      </button>
    </div>
  );
};
