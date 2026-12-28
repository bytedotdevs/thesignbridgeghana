import React from 'react';
import { Link } from 'react-router-dom';

const LINKS = [
  { to: '/categories', label: 'Topics' },
  { to: '/alphabet', label: 'Alphabet' },
  { to: '/numerals', label: 'Numbers' },
  { to: '/schools', label: 'Deaf schools' },
  { to: '/about', label: 'About' },
];

export const AppFooter: React.FC = () => (
  <footer className="footer on-dark">
    <div className="wrap">
      <p className="brand">
        <span className="footer-logo">
          <img src="/images/brand-symbol-s.png" alt="" width={245} height={260} loading="lazy" />
        </span>
        SignBridge Ghana
      </p>
      <nav aria-label="Footer">
        {LINKS.map((link) => (
          <Link key={link.to} to={link.to}>
            {link.label}
          </Link>
        ))}
      </nav>
      <p className="footer-source">Signs from the Ghanaian Sign Language Dictionary, 2018</p>
    </div>
  </footer>
);
