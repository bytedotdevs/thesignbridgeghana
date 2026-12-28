import React, { useRef } from 'react';
import { Maximize2, X } from 'lucide-react';
import { GSLSearchIndexItem } from '../../types/dictionary';
import { SignPhoto } from '../common/SignPhoto';

const SWIPE = 60;

interface ZoomPhotoProps {
  sign: GSLSearchIndexItem;
  onPrevious?: () => void;
  onNext?: () => void;
}

/** A sign's photo. Tap it to fill the screen, or swipe to the next sign. */
export const ZoomPhoto: React.FC<ZoomPhotoProps> = ({ sign, onPrevious, onNext }) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);

  const open = () => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    // On a tall screen the photo is wider than the view, so begin at its middle.
    const pan = dialog.querySelector('.zoom-pan');
    if (pan) pan.scrollLeft = (pan.scrollWidth - pan.clientWidth) / 2;
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    const from = start.current;
    start.current = null;
    if (!from) return;
    const dx = e.changedTouches[0].clientX - from.x;
    const dy = e.changedTouches[0].clientY - from.y;
    if (Math.abs(dx) < SWIPE || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (dx < 0) onNext?.();
    else onPrevious?.();
  };

  return (
    <>
      <button
        type="button"
        className="zoom-open"
        aria-label={`Enlarge the photo of ${sign.word.toLowerCase()}`}
        onClick={open}
        onTouchStart={(e) => {
          // Two fingers means pinch, not swipe.
          start.current =
            e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
        }}
        onTouchEnd={onTouchEnd}
      >
        <SignPhoto sign={sign} eager />
        <span className="zoom-mark">
          <Maximize2 size={20} aria-hidden />
        </span>
      </button>
      <dialog
        ref={dialogRef}
        className="zoom"
        aria-label={sign.word.toLowerCase()}
        onClick={(e) => e.target === e.currentTarget && dialogRef.current?.close()}
      >
        <div className="zoom-pan" tabIndex={-1}>
          <SignPhoto sign={sign} />
        </div>
        <button
          type="button"
          className="icon-btn icon-btn-lime zoom-close"
          aria-label="Close"
          onClick={() => dialogRef.current?.close()}
        >
          <X size={22} aria-hidden />
        </button>
      </dialog>
    </>
  );
};
