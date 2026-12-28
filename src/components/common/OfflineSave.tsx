import React, { useEffect, useState } from 'react';
import { useDictionary } from '../../context/DictionaryContext';
import {
  countSavedPhotos,
  offlineSupported,
  savePhotosOffline,
} from '../../services/offlineService';

/** Lets a class or clinic with poor internet keep all the photos on the device. */
export const OfflineSave: React.FC = () => {
  const { searchIndex } = useDictionary();
  const [done, setDone] = useState(0);
  const [status, setStatus] = useState<'idle' | 'saving' | 'failed'>('idle');
  const total = searchIndex.length;

  useEffect(() => {
    if (!total || !offlineSupported()) return;
    countSavedPhotos(searchIndex).then(setDone).catch(() => undefined);
  }, [searchIndex, total]);

  if (!offlineSupported() || !total) return null;

  if (done >= total) {
    return <p>All {total.toLocaleString('en-GH')} signs are saved on this device.</p>;
  }

  const save = async () => {
    setStatus('saving');
    try {
      await savePhotosOffline(searchIndex, setDone);
      setStatus('idle');
    } catch {
      setStatus('failed');
    }
  };

  if (status === 'saving') {
    return (
      <div>
        <progress max={total} value={done} aria-label="Saving signs for offline use" />
        <p>
          {done.toLocaleString('en-GH')} of {total.toLocaleString('en-GH')} saved. Keep this page
          open.
        </p>
      </div>
    );
  }

  return (
    <div>
      {status === 'failed' && (
        <p role="alert" style={{ marginBottom: 12 }}>
          The download stopped at {done.toLocaleString('en-GH')} signs. Check your connection, then
          continue.
        </p>
      )}
      <button type="button" className="btn" onClick={save}>
        {done > 0 && status === 'failed' ? 'Continue saving' : 'Save all signs offline (22 MB)'}
      </button>
    </div>
  );
};
