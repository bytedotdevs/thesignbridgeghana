import React from 'react';
import { Link } from 'react-router-dom';

export const AppFooter: React.FC = () => (
  <footer className="footer on-dark">
    <div className="wrap">
      <div className="footer-about">
        <p className="brand">SignBridge Ghana</p>
        <p style={{ marginTop: 12, maxWidth: '52ch' }}>
          Signs, photos and descriptions come from the Ghanaian Sign Language Dictionary, third
          edition (2018), by the Special Education Division of the Ghana Education Service and the
          Ghana National Association of the Deaf.
        </p>
      </div>
      <nav aria-label="Learn">
        <ul>
          <li><Link to="/dictionary">Dictionary</Link></li>
          <li><Link to="/categories">Topics</Link></li>
          <li><Link to="/alphabet">Alphabet</Link></li>
          <li><Link to="/numerals">Numbers</Link></li>
        </ul>
      </nav>
      <nav aria-label="More">
        <ul>
          <li><Link to="/translate">Translate</Link></li>
          <li><Link to="/schools">Deaf schools</Link></li>
          <li><Link to="/about">About</Link></li>
          <li>
            <a href="https://gnadgh.org" target="_blank" rel="noopener noreferrer">
              GNAD website
            </a>
          </li>
        </ul>
      </nav>
    </div>
  </footer>
);
