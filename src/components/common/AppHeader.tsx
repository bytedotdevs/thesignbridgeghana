import React, { useEffect, useState } from 'react';
import { NavLink, Link, useLocation } from 'react-router-dom';
import { BookOpen, Bookmark, House, Languages, Menu, X } from 'lucide-react';

/** The pages people come back to. They live in the floating bar. */
const MAIN = [
  { to: '/', label: 'Home', icon: House },
  { to: '/dictionary', label: 'Dictionary', icon: BookOpen },
  { to: '/translate', label: 'Translate', icon: Languages },
  { to: '/favorites', label: 'Saved', icon: Bookmark },
];

const MORE = [
  { to: '/categories', label: 'Topics' },
  { to: '/alphabet', label: 'Alphabet' },
  { to: '/numerals', label: 'Numbers' },
  { to: '/schools', label: 'Deaf schools' },
  { to: '/about', label: 'About' },
];

export const AppHeader: React.FC = () => {
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();

  useEffect(() => setMenuOpen(false), [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [menuOpen]);

  return (
    <>
      <header className="header">
        <div className="wrap">
          <Link to="/" className="brand">
            <img src="/images/brand-symbol-s.png" alt="" width={245} height={260} />
            SignBridge Ghana
          </Link>
          <nav className="nav" aria-label="More pages">
            {MORE.map((link) => (
              <NavLink key={link.to} to={link.to}>
                {link.label}
              </NavLink>
            ))}
          </nav>
          <button
            type="button"
            className="icon-btn menu-btn"
            aria-expanded={menuOpen}
            aria-controls="menu"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? <X size={26} aria-hidden /> : <Menu size={26} aria-hidden />}
          </button>
        </div>
      </header>

      {menuOpen && (
        <nav id="menu" className="menu on-lime" aria-label="All pages">
          {[...MAIN, ...MORE].map((link) => (
            <NavLink key={link.to} to={link.to} onClick={() => setMenuOpen(false)}>
              {link.label}
            </NavLink>
          ))}
        </nav>
      )}

      <TabBar />
    </>
  );
};

const RADIUS = 28;
const PITCH = 80;
const BAR_WIDTH = PITCH * (MAIN.length - 1) + RADIUS * 2;

/** Circles joined by narrow necks, drawn as one outline. */
const barOutline = (): string => {
  const edge = RADIUS * Math.SQRT1_2;
  const neck = 6;
  const last = MAIN.length - 1;
  const parts = [`M ${-edge} ${-edge} A ${RADIUS} ${RADIUS} 0 0 1 ${edge} ${-edge}`];
  for (let i = 0; i < last; i++) {
    const x = i * PITCH;
    const middle = x + PITCH / 2;
    parts.push(
      `C ${x + edge + 8} ${-edge + 8} ${middle - 9} ${-neck} ${middle} ${-neck}`,
      `C ${middle + 9} ${-neck} ${x + PITCH - edge - 8} ${-edge + 8} ${x + PITCH - edge} ${-edge}`
    );
    if (i + 1 < last) parts.push(`A ${RADIUS} ${RADIUS} 0 0 1 ${x + PITCH + edge} ${-edge}`);
  }
  parts.push(`A ${RADIUS} ${RADIUS} 0 1 1 ${last * PITCH - edge} ${edge}`);
  for (let i = last; i > 0; i--) {
    const x = i * PITCH;
    const middle = x - PITCH / 2;
    parts.push(
      `C ${x - edge - 8} ${edge - 8} ${middle + 9} ${neck} ${middle} ${neck}`,
      `C ${middle - 9} ${neck} ${x - PITCH + edge + 8} ${edge - 8} ${x - PITCH + edge} ${edge}`
    );
    if (i > 1) parts.push(`A ${RADIUS} ${RADIUS} 0 0 1 ${x - PITCH - edge} ${edge}`);
  }
  parts.push(`A ${RADIUS} ${RADIUS} 0 0 1 ${-edge} ${-edge} Z`);
  return parts.join(' ');
};

const OUTLINE = barOutline();

const TabBar: React.FC = () => {
  const { pathname } = useLocation();
  const active = MAIN.findIndex(({ to }) =>
    to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`)
  );

  return (
    <nav className="tabs" aria-label="Main">
      <svg
        className="tabs-shape"
        viewBox={`${-RADIUS - 4} ${-RADIUS - 4} ${BAR_WIDTH + 8} ${RADIUS * 2 + 8}`}
        width={BAR_WIDTH + 8}
        height={RADIUS * 2 + 8}
        aria-hidden
      >
        <path d={OUTLINE} />
        {active >= 0 && (
          <g className="tabs-current" style={{ transform: `translateX(${active * PITCH}px)` }}>
            <circle r={RADIUS + 3} />
            <circle className="tabs-light" r={RADIUS - 2} />
          </g>
        )}
      </svg>
      {MAIN.map(({ to, label, icon: Icon }) => (
        <NavLink key={to} to={to} end={to === '/'}>
          <Icon size={24} strokeWidth={1.9} aria-hidden />
          <span className="tab-label">{label}</span>
        </NavLink>
      ))}
    </nav>
  );
};
