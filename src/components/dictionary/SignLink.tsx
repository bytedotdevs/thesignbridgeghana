import React from 'react';
import { Link, useNavigate } from 'react-router-dom';

const PHOTO = 'sign-photo';

/** Resolves once the sign page is on screen, or after a moment if it is slow. */
const signPageShown = (slug: string): Promise<void> =>
  new Promise((resolve) => {
    const shown = () => document.querySelector(`[data-sign="${slug}"]`) !== null;
    const finish = () => {
      observer.disconnect();
      clearTimeout(timer);
      // Lets the page scroll to the top before the browser captures it.
      setTimeout(resolve, 0);
    };
    const observer = new MutationObserver(() => shown() && finish());
    const timer = setTimeout(finish, 400);
    observer.observe(document.body, { childList: true, subtree: true });
  });

interface SignLinkProps {
  slug: string;
  className?: string;
  children: React.ReactNode;
}

/**
 * A link to a sign. Where the browser can, the photo in the card grows into
 * the photo on the sign's page.
 */
export const SignLink: React.FC<SignLinkProps> = ({ slug, className, children }) => {
  const navigate = useNavigate();
  const to = `/dictionary/${slug}`;

  const onClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    const newTab = e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;
    const photo = e.currentTarget.closest('.card, .school, .raised, .topic-card')?.querySelector<HTMLElement>('.photo');
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (newTab || still || !photo || !('startViewTransition' in document)) return;

    e.preventDefault();
    photo.style.setProperty('view-transition-name', PHOTO);
    const transition = document.startViewTransition(() => {
      photo.style.removeProperty('view-transition-name');
      const shown = signPageShown(slug);
      navigate(to);
      return shown;
    });
    // A skipped animation still opens the page.
    transition.ready.catch(() => undefined);
  };

  return (
    <Link className={className} to={to} onClick={onClick}>
      {children}
    </Link>
  );
};
