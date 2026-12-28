import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Fingerspell, handSize, handSrc } from '../components/common/Fingerspell';
import { useDictionary } from '../context/DictionaryContext';
import { signCount } from '../utils/text';
import { usePageTitle } from '../utils/usePageTitle';

const LETTERS: Record<string, string> = {
  A: 'Fist, with the thumb beside the index finger.',
  B: 'Flat hand, four fingers up, thumb folded in.',
  C: 'Fingers and thumb curve into a C.',
  D: 'Index finger up. The others curve to meet the thumb.',
  E: 'Fingers bend down, thumb tucked under them.',
  F: 'Index finger and thumb touch. Three fingers up.',
  G: 'Index finger points sideways, thumb up.',
  H: 'Index and middle fingers together, pointing sideways.',
  I: 'Little finger up, the rest in a fist.',
  J: 'Start with I, then draw a J downward.',
  K: 'Index and middle fingers up and apart, thumb between them.',
  L: 'Index finger up, thumb out, making an L.',
  M: 'Three fingers folded over the thumb.',
  N: 'Two fingers folded over the thumb.',
  O: 'All fingers curve to meet the thumb.',
  P: 'Like K, turned to point down.',
  Q: 'Index finger and thumb point down.',
  R: 'Index and middle fingers crossed.',
  S: 'Fist, with the thumb across the fingers.',
  T: 'Fist, with the thumb between index and middle fingers.',
  U: 'Index and middle fingers up, held together.',
  V: 'Index and middle fingers up, spread apart.',
  W: 'Three fingers up, spread apart.',
  X: 'Index finger bent like a hook.',
  Y: 'Thumb and little finger out, the rest folded.',
  Z: 'Index finger draws a Z in the air.',
};

/** Where each hand sits on the book's handshapes plate, as a square of CROP pixels. */
const CROP = 330;
const SHAPES = [
  { name: 'ILY hand', how: 'Thumb, index and little fingers out.', x: 91, y: 40 },
  { name: 'Flat hand', how: 'Palm flat, fingers together.', x: 408, y: 40 },
  { name: 'AND hand', how: 'Fingertips close onto the thumb.', x: 768, y: 40 },
  { name: 'Clawed hand', how: 'Fingers apart and curled.', x: 1126, y: 40 },
  { name: 'Bent hand', how: 'Fingers together, bent at the knuckles.', x: 265, y: 475 },
  { name: 'Open hand', how: 'All five fingers spread.', x: 618, y: 475 },
  { name: 'Curved hand', how: 'Fingers together, gently curved.', x: 941, y: 475 },
];

/** One letter's photo, sized so hands keep their true proportions side by side. */
const Hand: React.FC<{ letter: string; size: number; style?: React.CSSProperties }> = ({
  letter,
  size,
  style,
}) => {
  const [width, height] = handSize(letter);
  return (
    <img
      src={handSrc(letter)}
      alt=""
      width={width}
      height={height}
      loading="lazy"
      style={{ height: (size * height) / 262, width: 'auto', ...style }}
    />
  );
};

const AlphabetPage: React.FC = () => {
  usePageTitle('Alphabet');
  const { manifest } = useDictionary();
  const [params] = useSearchParams();
  const [word, setWord] = useState((params.get('word') ?? '').slice(0, 18));

  return (
    <>
      <section className="speller lime on-lime">
        <div className="wrap">
          <h1>Spell your name</h1>
          <input
            className="field"
            style={{ maxWidth: 480, marginTop: 24 }}
            value={word}
            maxLength={18}
            onChange={(e) => setWord(e.target.value)}
            placeholder="Type a name or a word"
            aria-label="Name or word to spell"
            autoComplete="off"
          />
          <div className="hero-stage">
            <Fingerspell text={word.trim() || 'Ama Kofi'} stagger={word ? 0 : 70} maxHeight={220} />
          </div>
        </div>
      </section>

      <div className="wrap">
        <section className="section">
          <h2 style={{ marginBottom: 28 }}>A to Z</h2>
          <ul className="hand-cards">
            {Object.entries(LETTERS).map(([letter, how]) => {
              const [width, height] = handSize(letter);
              const count = manifest?.letterCounts[letter];
              return (
                <li key={letter} className="hand-card">
                  <div className="hand-box">
                    <img src={handSrc(letter)} alt="" width={width} height={height} loading="lazy" />
                  </div>
                  <h3>{letter}</h3>
                  <p>{how}</p>
                  {count ? (
                    <Link className="link" to={`/dictionary?letter=${letter}`}>
                      {signCount(count)}
                      <span className="sr-only"> starting with {letter}</span>
                    </Link>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>

        <section className="section" style={{ paddingTop: 0 }}>
          <h2>Be easy to read</h2>
          <p className="lede" style={{ marginBlock: '8px 24px' }}>
            Four habits that help people follow your spelling.
          </p>
          <ul className="tips">
            <li className="raised">
              <div className="tip-show" aria-hidden>
                <Hand letter="G" size={104} style={{ margin: '0 -20px -12px 0' }} />
                <Hand letter="D" size={134} style={{ marginBottom: 14 }} />
              </div>
              <h3>Keep your hand still</h3>
              <p>
                A bouncing hand is hard to read. To practise, rest a finger of your other hand on
                your wrist.
              </p>
            </li>
            <li className="raised">
              <div className="tip-show" aria-hidden>
                <Hand letter="C" size={104} style={{ filter: 'blur(4px)', opacity: 0.45 }} />
                <Hand letter="C" size={150} style={{ marginBottom: -10 }} />
              </div>
              <h3>Clear beats fast</h3>
              <p>Shape each letter fully. A slow word is understood, a sloppy one is not.</p>
            </li>
            <li className="raised">
              <div className="tip-show tip-pause" aria-hidden>
                {['K', 'O', 'F', 'I'].map((letter) => (
                  <React.Fragment key={letter}>
                    <Hand letter={letter} size={112} />
                    {letter !== 'I' && <span />}
                  </React.Fragment>
                ))}
              </div>
              <h3>Pause between letters</h3>
              <p>Start slowly, with a small pause after each letter. Speed comes later.</p>
            </li>
            <li className="raised">
              <div className="tip-show tip-drift" aria-hidden>
                {['INTER', 'MED', 'IATE'].map((part) => (
                  <div key={part} style={{ flex: part.length }}>
                    <Fingerspell text={part} maxHeight={78} />
                  </div>
                ))}
              </div>
              <h3>Drift to the right</h3>
              <p>
                Move your hand slightly as you spell, and break long words into parts, like
                INTER-MED-IATE.
              </p>
            </li>
          </ul>
        </section>

        <section className="section" style={{ paddingTop: 0 }}>
          <h2>Seven handshapes to know</h2>
          <p className="lede" style={{ marginBlock: '8px 24px' }}>
            Sign descriptions use these names, such as “place the flat hand” or “the AND hand”.
          </p>
          <ul className="shapes">
            {SHAPES.map(({ name, how, x, y }) => (
              <li key={name} className="raised">
                <div className="shape-photo">
                  <img
                    src="/data/dictionary/images/plates/common-handshapes.webp"
                    alt=""
                    width={1482}
                    height={2014}
                    loading="lazy"
                    style={{ left: `${(-x / CROP) * 100}%`, top: `${(-y / CROP) * 100}%` }}
                  />
                </div>
                <h3>{name}</h3>
                <p>{how}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
};

export default AlphabetPage;
