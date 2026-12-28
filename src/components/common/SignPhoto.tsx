import React from 'react';
import { GSLSearchIndexItem } from '../../types/dictionary';

interface SignPhotoProps {
  sign: Pick<GSLSearchIndexItem, 'image' | 'word' | 'frame'>;
  /** Pass an empty string where the word is printed right beside the photo. */
  alt?: string;
  eager?: boolean;
  className?: string;
}

/**
 * Shows only the photo from a dictionary scan. The scans carry wide white
 * margins, and `frame` says where the square photo sits inside them.
 */
export const SignPhoto: React.FC<SignPhotoProps> = ({ sign, alt, eager, className }) => {
  const [x, y, w] = sign.frame ?? [0.17, 0, 0.66, 1];
  return (
    <span className={className ? `photo ${className}` : 'photo'}>
      <img
        src={sign.image}
        alt={alt ?? `How to sign ${sign.word.toLowerCase()}`}
        width={717}
        height={467}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        style={{ width: `${100 / w}%`, transform: `translate(${-x * 100}%, ${-y * 100}%)` }}
      />
    </span>
  );
};
