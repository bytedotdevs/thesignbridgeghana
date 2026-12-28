import React, { Suspense, lazy, useEffect, useRef } from 'react';
import { BrowserRouter, Link, Route, Routes, useLocation, useNavigationType } from 'react-router-dom';
import { DictionaryProvider } from './context/DictionaryContext';
import { FavoritesProvider } from './context/FavoritesContext';
import { AppHeader } from './components/common/AppHeader';
import { BackToTop } from './components/common/BackToTop';
import { AppFooter } from './components/common/AppFooter';
import { ToastContainer } from './components/common/Toast';
import { PWAInstallPrompt } from './components/common/PWAInstallPrompt';
import { PagePlaceholder } from './components/common/LoadState';
import { HomePage } from './pages/HomePage';
import { reloadIfUpdated } from './updates';
import { usePageTitle } from './utils/usePageTitle';

const PAGES = {
  DictionaryPage: () => import('./pages/DictionaryPage'),
  SignPage: () => import('./pages/SignPage'),
  CategoriesPage: () => import('./pages/CategoriesPage'),
  AlphabetPage: () => import('./pages/AlphabetPage'),
  NumeralsPage: () => import('./pages/NumeralsPage'),
  SchoolsPage: () => import('./pages/SchoolsPage'),
  TranslatorPage: () => import('./pages/TranslatorPage'),
  FavoritesPage: () => import('./pages/FavoritesPage'),
  AboutPage: () => import('./pages/AboutPage'),
};

const DictionaryPage = lazy(PAGES.DictionaryPage);
const SignPage = lazy(PAGES.SignPage);
const CategoriesPage = lazy(PAGES.CategoriesPage);
const AlphabetPage = lazy(PAGES.AlphabetPage);
const NumeralsPage = lazy(PAGES.NumeralsPage);
const SchoolsPage = lazy(PAGES.SchoolsPage);
const TranslatorPage = lazy(PAGES.TranslatorPage);
const FavoritesPage = lazy(PAGES.FavoritesPage);
const AboutPage = lazy(PAGES.AboutPage);

/**
 * Fetches the other pages ahead, so opening one is instant. Waits until the
 * photos on this page have had the connection to themselves.
 */
const loadPagesAhead = () =>
  setTimeout(() => Object.values(PAGES).forEach((page) => page().catch(() => undefined)), 2500);

const NotFoundPage: React.FC = () => {
  usePageTitle('Page not found');
  return (
    <div className="wrap notice">
      <h1>This page does not exist</h1>
      <p className="lede">The link may be old. Every sign is still in the dictionary.</p>
      <Link className="btn btn-solid" to="/dictionary">
        Open the dictionary
      </Link>
    </div>
  );
};

const AppContent: React.FC = () => {
  const { pathname } = useLocation();
  const navigationType = useNavigationType();
  const mainRef = useRef<HTMLElement>(null);
  const firstRender = useRef(true);

  useEffect(() => {
    if (document.readyState === 'complete') loadPagesAhead();
    else window.addEventListener('load', loadPagesAhead, { once: true });
  }, []);

  // On a new page, start at the top and move keyboard and screen reader focus
  // there too. Going back leaves the scroll position to the browser.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    reloadIfUpdated();
    if (navigationType !== 'POP') window.scrollTo(0, 0);
    mainRef.current?.focus({ preventScroll: true });
  }, [pathname, navigationType]);

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <AppHeader />
      <main id="main" ref={mainRef} tabIndex={-1}>
        <Suspense fallback={<PagePlaceholder />}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/dictionary" element={<DictionaryPage />} />
            <Route path="/dictionary/:slug" element={<SignPage />} />
            <Route path="/categories" element={<CategoriesPage />} />
            <Route path="/alphabet" element={<AlphabetPage />} />
            <Route path="/numerals" element={<NumeralsPage />} />
            <Route path="/schools" element={<SchoolsPage />} />
            <Route path="/translate" element={<TranslatorPage />} />
            <Route path="/favorites" element={<FavoritesPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </main>
      <AppFooter />
      <BackToTop />
      <ToastContainer />
      <PWAInstallPrompt />
    </>
  );
};

export const App: React.FC = () => (
  <BrowserRouter>
    <DictionaryProvider>
      <FavoritesProvider>
        <AppContent />
      </FavoritesProvider>
    </DictionaryProvider>
  </BrowserRouter>
);

export default App;
