/**
 * PWAInstallPrompt — Shows a native-style install prompt for PWA
 */
import React, { useState, useEffect } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISSED_KEY = 'signbridge_install_dismissed';

const wasDismissed = (): boolean => {
  try {
    return localStorage.getItem(DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
};

export const PWAInstallPrompt: React.FC = () => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [shown, setShown] = useState(false);
  const [dismissed, setDismissed] = useState(wasDismissed);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setShown(true);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleDismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISSED_KEY, '1');
    } catch {
      // Private browsing: the choice lasts for this visit only.
    }
  };

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') setShown(false);
    setDeferredPrompt(null);
  };

  if (!shown || dismissed) return null;

  return (
    <aside className="install card" aria-label="Install the app">
      <h3>Keep SignBridge on this device</h3>
      <p>It opens from your home screen and works without internet.</p>
      <div className="row">
        <button type="button" className="btn btn-solid" onClick={handleInstall}>
          Install
        </button>
        <button type="button" className="btn" onClick={handleDismiss}>
          Not now
        </button>
      </div>
    </aside>
  );
};
