import React from 'react';
import { Link } from 'react-router-dom';
import { Play } from 'lucide-react';
import { GSLSearchIndexItem } from '../../types/dictionary';
import { isLongWord, sentenceCase } from '../../utils/text';
import { SaveButton } from '../common/SaveButton';
import { SignPhoto } from '../common/SignPhoto';
import { SignLink } from './SignLink';

export const Headword: React.FC<{ word: string }> = ({ word }) => (
  <span className="headword" data-long={isLongWord(word) || undefined}>
    {word}
  </span>
);

export const SignTile: React.FC<{ sign: GSLSearchIndexItem }> = ({ sign }) => (
  <li className="tile card">
    <SignLink className="tile-link" slug={sign.slug}>
      <SignPhoto sign={sign} alt="" />
      <span className="caption">
        <Headword word={sign.word} />
      </span>
    </SignLink>
    <SaveButton sign={sign} />
  </li>
);

/** A sign with its description. The round buttons play it and save it. */
export const SignRow: React.FC<{ sign: GSLSearchIndexItem }> = ({ sign }) => (
  <li>
    <div className="sign-row card">
      <SignPhoto sign={sign} alt="" />
      <div>
        <p className="topic">{sentenceCase(sign.category)}</p>
        <SignLink className="tile-link" slug={sign.slug}>
          <Headword word={sign.word} />
        </SignLink>
        <p className="definition">{sign.definition}</p>
      </div>
    </div>
    <div className="row-actions">
      <SaveButton sign={sign} />
      <Link
        className="icon-btn icon-btn-lime"
        to={`/translate?text=${encodeURIComponent(sign.primaryWord.toLowerCase())}`}
        aria-label={`Watch ${sign.primaryWord.toLowerCase()} signed`}
      >
        <Play size={20} fill="currentColor" aria-hidden />
      </Link>
    </div>
  </li>
);
