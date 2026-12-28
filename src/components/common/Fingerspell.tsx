import React from 'react';
import handSizes from '../../data/hands.json';

const SIZES = handSizes as unknown as Record<string, [number, number]>;
const TALLEST = 262;
const GAP = 0.05;
const SPACE = 0.3;

export const handSrc = (key: string): string =>
  `/data/dictionary/images/hands/${key.toLowerCase()}.webp`;

export const hasHand = (key: string): boolean => key.toUpperCase() in SIZES;

export const handSize = (key: string): [number, number] => SIZES[key.toUpperCase()];

interface FingerspellProps {
  text: string;
  /** Tallest a hand may get. The row always shrinks to fit its container. */
  maxHeight?: number;
  /** Delay between letters, for the first time a word appears. */
  stagger?: number;
  showLetters?: boolean;
  /** For hands far down a page. */
  lazy?: boolean;
}

/** Spells a word with the hand photos from the dictionary's alphabet plate. */
export const Fingerspell: React.FC<FingerspellProps> = ({
  text,
  maxHeight = 280,
  stagger = 0,
  showLetters = true,
  lazy = false,
}) => {
  const chars = text
    .toUpperCase()
    .trim()
    .split('')
    .filter((c) => c === ' ' || hasHand(c));
  if (!chars.some((c) => c !== ' ')) return null;

  // Width of the row in units of hand height, used to scale it to fit.
  const units = chars.reduce(
    (sum, c) => sum + GAP + (c === ' ' ? SPACE : SIZES[c][0] / TALLEST),
    0
  );

  return (
    <div
      className="spell"
      role="img"
      aria-label={`${text.trim()}, fingerspelled`}
      style={{ '--max-h': `${maxHeight}px`, '--stagger': `${stagger}ms` } as React.CSSProperties}
    >
      <ol style={{ '--units': units.toFixed(3) } as React.CSSProperties}>
        {chars.map((c, i) =>
          c === ' ' ? (
            <li key={`${i}-space`} className="space" />
          ) : (
            <li key={`${i}-${c}`} style={{ '--i': i } as React.CSSProperties}>
              <img
                className="hand"
                src={handSrc(c)}
                alt=""
                loading={lazy ? 'lazy' : undefined}
                width={SIZES[c][0]}
                height={SIZES[c][1]}
                style={{ '--r': (SIZES[c][1] / TALLEST).toFixed(3) } as React.CSSProperties}
              />
              {showLetters && <span className="letter">{c}</span>}
            </li>
          )
        )}
      </ol>
    </div>
  );
};
