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
            <Fingerspell text={word.trim() || 'Ama Kofi'} stagger={word ? 0 : 70} maxHeight={300} />
          </div>
        </div>
      </section>

      <div className="wrap">
        <section className="section">
          <h2 style={{ marginBottom: 28 }}>A to Z</h2>
          <ul className="grid">
            {Object.entries(LETTERS).map(([letter, how]) => {
              const [width, height] = handSize(letter);
              const count = manifest?.letterCounts[letter];
              return (
                <li key={letter} className="hand-tile card">
                  <div className="hand-box">
                    <img src={handSrc(letter)} alt="" width={width} height={height} loading="lazy" />
                  </div>
                  <h3 className="big">{letter}</h3>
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
          <h2 style={{ marginBottom: 28 }}>Be easy to read</h2>
          <div className="rules">
            <div>
              <h3>Keep your hand still</h3>
              <p>
                A bouncing hand is hard to read. Practise with one finger of your other hand resting
                on your wrist.
              </p>
            </div>
            <div>
              <h3>Clear beats fast</h3>
              <p>Shape each letter fully. A slow word is understood, a sloppy one is not.</p>
            </div>
            <div>
              <h3>Pause between letters</h3>
              <p>Start slowly, with a small pause after each letter. Speed comes later.</p>
            </div>
            <div>
              <h3>Drift to the right</h3>
              <p>
                Move your hand slightly as you spell, and break long words into parts, like
                INTER-MED-IATE.
              </p>
            </div>
          </div>
        </section>

        <section className="section" style={{ paddingTop: 0 }}>
          <h2 style={{ marginBottom: 14 }}>Seven handshapes to know</h2>
          <p className="lede" style={{ marginBottom: 24 }}>
            Sign descriptions use these names, such as “place the flat hand” or “the AND hand”.
          </p>
          <div className="plate-crop card">
            <img
              src="/data/dictionary/images/plates/common-handshapes.webp"
              alt="Photos of the ILY hand, flat hand, AND hand, clawed hand, bent hand, open hand and curved hand"
              width={1482}
              height={2014}
              loading="lazy"
            />
          </div>
        </section>
      </div>
    </>
  );
};

export default AlphabetPage;
