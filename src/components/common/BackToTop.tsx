import React, { useEffect, useState } from 'react';
import { ArrowUp } from 'lucide-react';

/** A small round button that appears once the page is scrolled a screen down. */
export const BackToTop: React.FC = () => {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const update = () => setShown(window.scrollY > window.innerHeight);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

  if (!shown) return null;

  const toTop = () => {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // The button is about to disappear, so hand its focus to the page.
    document.getElementById('main')?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
  };

  return (
    <button type="button" className="to-top" onClick={toTop} aria-label="Back to top">
      <ArrowUp size={20} aria-hidden />
    </button>
  );
};
