import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { Camera, LucideIcon, Pencil } from 'lucide-react';
import { LoadState } from '../components/common/LoadState';
import { SignToTextView } from '../components/translator/SignToTextView';
import { TextToSignAvatar } from '../components/translator/TextToSignAvatar';
import { useDictionary } from '../context/DictionaryContext';
import { usePageTitle } from '../utils/usePageTitle';

type Mode = 'text' | 'camera';

const TABS: { id: Mode; label: string; icon: LucideIcon }[] = [
  { id: 'text', label: 'Words to sign', icon: Pencil },
  { id: 'camera', label: 'Sign to words', icon: Camera },
];

const TranslatorPage: React.FC = () => {
  usePageTitle('Translate');
  const { isLoading, error } = useDictionary();
  const [params, setParams] = useSearchParams();
  const mode: Mode = params.get('mode') === 'camera' ? 'camera' : 'text';
  const text = params.get('text')?.slice(0, 200) ?? undefined;

  if (isLoading || error) return <LoadState />;

  const choose = (id: Mode) =>
    setParams(id === 'camera' ? { mode: 'camera' } : {}, { replace: true });

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const other: Mode = mode === 'text' ? 'camera' : 'text';
    choose(other);
    document.getElementById(`tab-${other}`)?.focus();
  };

  return (
    <div className="wrap">
      <div className="page-head">
        <h1>Translate</h1>
      </div>
      <div className="mode-tabs" role="tablist" aria-label="Direction" onKeyDown={onKeyDown}>
        {TABS.map((tab) => (
          <button
            key={tab.id}
            id={`tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={mode === tab.id}
            aria-controls="mode-panel"
            tabIndex={mode === tab.id ? 0 : -1}
            onClick={() => choose(tab.id)}
          >
            {tab.label}
            <span className="disc">
              <tab.icon size={20} aria-hidden />
            </span>
          </button>
        ))}
      </div>
      <div className="mode-panel" id="mode-panel" role="tabpanel" aria-labelledby={`tab-${mode}`}>
        {mode === 'text' ? <TextToSignAvatar initialText={text} /> : <SignToTextView />}
      </div>
    </div>
  );
};

export default TranslatorPage;
