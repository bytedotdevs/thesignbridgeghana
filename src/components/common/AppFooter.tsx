import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUp } from 'lucide-react';
import { Fingerspell } from './Fingerspell';

const GROUPS = [
  {
    title: 'Learn',
    links: [
      { to: '/dictionary', label: 'Dictionary' },
      { to: '/categories', label: 'Topics' },
      { to: '/alphabet', label: 'Alphabet' },
      { to: '/numerals', label: 'Numbers' },
    ],
  },
  {
    title: 'Use it',
    links: [
      { to: '/translate', label: 'Words to sign' },
      { to: '/translate?mode=camera', label: 'Sign to words' },
      { to: '/favorites', label: 'Saved signs' },
    ],
  },
  {
    title: 'Community',
    links: [
      { to: '/schools', label: 'Deaf schools' },
      { to: '/about', label: 'About' },
    ],
  },
];

export const AppFooter: React.FC = () => {
  const toTop = () => {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
  };

  return (
    <footer className="footer on-dark">
      <div className="wrap">
        <div className="footer-thanks leaf leaf-lime on-lime">
          <div>
            <h2>Medaase</h2>
            <p>That is “thank you” in Twi, spelled by hand.</p>
          </div>
          {/* “Medaase” is a Twi word, so the hands spell it letter by letter. */}
          <Fingerspell text="Medaase" maxHeight={140} showLetters={false} lazy />
        </div>

        <div className="footer-main">
          <div className="footer-about">
            <p className="brand">
              <span className="footer-logo">
                <img src="/images/brand-symbol-s.png" alt="" width={245} height={260} loading="lazy" />
              </span>
              SignBridge Ghana
            </p>
            <p>The Ghanaian Sign Language dictionary, free on any phone, with or without internet.</p>
            <button type="button" className="btn btn-small btn-lime" onClick={toTop}>
              <ArrowUp size={18} aria-hidden />
              Back to top
            </button>
          </div>
          {GROUPS.map((group) => (
            <nav key={group.title} aria-label={group.title}>
              <h3>{group.title}</h3>
              <ul>
                {group.links.map((link) => (
                  <li key={link.to}>
                    <Link to={link.to}>{link.label}</Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <p className="footer-source">
          Signs, photos and descriptions come from the Ghanaian Sign Language Dictionary, third
          edition (2018), by the Special Education Division of the Ghana Education Service and the{' '}
          <a href="https://gnadgh.org" target="_blank" rel="noopener noreferrer">
            Ghana National Association of the Deaf
          </a>
          .
        </p>
      </div>
    </footer>
  );
};
