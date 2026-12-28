# SignBridge Ghana design system

The look follows a reference the project owner chose: white pages, one bright
green, charcoal cards with a single square corner, and a floating bar of linked
circles. The dictionary's own photos carry the content. All styles are in
`src/styles/index.css`.

## Colour

| Token | Value | Use |
| --- | --- | --- |
| `--lime` | `#88fd66` | Current page, primary round buttons, the ribbon, the fingerspelling stage |
| `--lime-soft` | `#dcffd1` | Notes and hints |
| `--charcoal` | `#262324` | Text, main cards, solid buttons, the bar |
| `--text-2` | `#5d5859` | Secondary text |
| `--line` | `#dfe1de` | Card borders |
| `--wash` | `#f4f5f3` | Photo placeholders, the figure's background |
| `--red` | `#b3261e` | Errors only |

Text on lime is always charcoal. Never set lime text on white: it cannot be read.

## Type

Open Sans, self-hosted, with weight and width axes. Headings are 600. Long
headwords narrow to 75% width instead of shrinking or breaking.

## Shapes

- **Leaf** (`.leaf`): a charcoal or lime card with three deep corners and one
  square corner. Pair it with `.leaf-end`, which turns the square corner to the
  opposite side. Use it for the few main choices on a page, not for lists.
- **Card** (`.card`): white, thin border, 18px corners, no shadow. Use it for
  rows and small panels.
- **Sign tile** (`.tile`): a small raised card with 28px corners. Add `swipe` to a
  short `.grid` of them to make it one sideways row on phones.
- **Raised card** (`.raised`, `.school`, `.hand-card`, `.topic-card`): a white leaf
  with `--shadow`. Use it where each card stands alone.
- **Back to top** (`BackToTop.tsx`): a small round lime button at the bottom
  right, shown after one screen of scrolling.
- **Disc** (`.disc`): a white circle with a lime rim that holds a card's icon.
- **Ribbon** (`Ribbon.tsx`): one lime line behind the home screen. Home only.
- **Floating bar** (`AppHeader.tsx`): Home, Dictionary, Translate and Saved. The
  lime circle slides to the current page and each icon has its name below. Other pages sit in the top links, or
  in the menu on a phone, which is white.

## Motion

- A first visit opens with the logo's hands meeting (`index.html`, `src/intro.ts`).
  It covers loading time, can be skipped with a tap, and never plays twice.
- A sign's photo grows from its card into its page (`SignLink.tsx`).
- All of it is off for people who ask for reduced motion.

## Desktop

Pages stop at 1200px wide and use tight spacing. A photo card must fit on a laptop
screen whole, so sign photos stay around 340 to 420px. The rules sit together at
the end of `index.css`.

## Photos

The signing figure on Translate is always on to start with, with the photo beside
it. The figure is a rough guide, so the photo is never dropped.

`scripts/detect_frames.py` finds the square photo inside each dictionary scan
and `SignPhoto` crops to it. `scripts/cut_handshapes.py` cuts the letter and
number hands out of the book's plates for `Fingerspell`.

## Words

Sentence case, plain verbs, no badges or slogans. Say what a feature really
does. The figure approximates and the camera guesses, and the pages say so.
