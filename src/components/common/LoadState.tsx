import React from 'react';
import { useDictionary } from '../../context/DictionaryContext';

/** What to show while the dictionary data loads, or when it could not. */
export const LoadState: React.FC = () => {
  const { error, reload } = useDictionary();
  return (
    <div className="wrap notice" role="status">
      {error ? (
        <>
          <h2>The dictionary did not load</h2>
          <p>Check your connection, then try again.</p>
          <button type="button" className="btn btn-solid" onClick={reload}>
            Try again
          </button>
        </>
      ) : (
        <p>Loading the dictionary</p>
      )}
    </div>
  );
};
