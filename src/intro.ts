const SEEN = 'signbridge_intro_seen';
/** Long enough for the hands to meet and the star to land. */
const SHORTEST = 1250;
/** On a slow connection the page shows its own placeholders after this. */
const LONGEST = 4000;
const FLIGHT = 550;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, ms)));

/**
 * Ends the logo opening in index.html: once the page has loaded, the logo
 * flies to its place in the header. A tap or a key ends it early.
 */
export async function finishIntro(): Promise<void> {
  const root = document.documentElement;
  const logo = document.getElementById('intro-logo');
  if (!root.classList.contains('intro') || !logo) return;

  const loaded = new Promise<void>((resolve) => {
    if (document.readyState === 'complete') resolve();
    else window.addEventListener('load', () => resolve(), { once: true });
  });
  const skipped = new Promise<void>((resolve) => {
    window.addEventListener('pointerdown', () => resolve(), { once: true });
    window.addEventListener('keydown', () => resolve(), { once: true });
  });
  // Page time starts when the visit does, which is when the hands start to move.
  await Promise.race([
    skipped,
    wait(LONGEST - performance.now()),
    Promise.all([loaded, wait(SHORTEST - performance.now())]),
  ]);

  try {
    localStorage.setItem(SEEN, '1');
  } catch {
    // Private browsing: it plays again on the next visit.
  }

  const home = document.querySelector('.brand img')?.getBoundingClientRect();
  root.classList.add('intro-leaving');
  if (home) {
    const from = logo.getBoundingClientRect();
    logo.style.transform = `translate(${home.left - from.left}px, ${home.top - from.top}px) scale(${home.width / from.width})`;
    await wait(FLIGHT);
  }
  root.classList.remove('intro', 'intro-leaving');
  document.getElementById('intro')?.remove();
}
