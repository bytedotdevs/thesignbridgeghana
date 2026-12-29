/**
 * Camera in, words out.
 *
 * Shows the live camera with the signer and their hands marked, and offers the
 * dictionary photos closest to their hands as guesses they can accept or swap.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Camera, CameraOff, Copy, Delete, Settings2, SwitchCamera, Volume2 } from 'lucide-react';
import { useDictionary } from '../../context/DictionaryContext';
import { useFavorites } from '../../context/FavoritesContext';
import { SignPhoto } from '../common/SignPhoto';
import { SignDetector, detectorMegabytes, type DetectorFrame } from '../../services/signDetector';
import type { Point } from '../../services/signMatcher';
import { findNewVersion } from '../../updates';
import { GSLSearchIndexItem } from '../../types/dictionary';

type Status = 'off' | 'starting' | 'loading' | 'on';
type Facing = 'user' | 'environment';
type VideoFilter = 'normal' | 'edges' | 'grayscale' | 'high-contrast';

interface Overlay {
  filter: VideoFilter;
  outline: boolean;
  boxes: boolean;
  mirror: boolean;
}

const FILTERS: Record<VideoFilter, { label: string; css: string }> = {
  normal: { label: 'Normal', css: 'none' },
  'high-contrast': {
    label: 'High contrast',
    css: 'contrast(160%) brightness(110%) saturate(140%)',
  },
  grayscale: { label: 'Black and white', css: 'grayscale(100%) contrast(140%) brightness(95%)' },
  edges: { label: 'Negative', css: 'contrast(240%) invert(90%) hue-rotate(180deg)' },
};

const cameraError = (err: unknown): string => {
  const name = (err as Error)?.name;
  if (name === 'NotAllowedError') {
    return 'The browser blocked the camera. Allow camera access for this site, then try again.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'No camera was found on this device.';
  }
  return 'The camera did not open. Close other apps that use it, then try again.';
};

const speak = (text: string) => {
  if (!('speechSynthesis' in window)) return;
  const utterance = new SpeechSynthesisUtterance(text.toLowerCase());
  utterance.rate = 0.95;
  utterance.lang = 'en-GB';
  window.speechSynthesis.speak(utterance);
};

export const SignToTextView: React.FC = () => {
  const { searchIndex } = useDictionary();
  const { showToast } = useFavorites();
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameRef = useRef<DetectorFrame | null>(null);
  const attemptRef = useRef(0);
  const cardRef = useRef<HTMLDivElement>(null);
  const detectorRef = useRef<SignDetector | null>(null);

  const [status, setStatus] = useState<Status>('off');
  const [progress, setProgress] = useState(0);
  const [outdated, setOutdated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [facing, setFacing] = useState<Facing>('user');
  const [handsInView, setHandsInView] = useState(false);
  const [guess, setGuess] = useState<GSLSearchIndexItem | null>(null);
  const [alternatives, setAlternatives] = useState<GSLSearchIndexItem[]>([]);
  const [words, setWords] = useState<string[]>([]);
  const [aloud, setAloud] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [threshold, setThreshold] = useState(0.55);
  const [overlay, setOverlay] = useState<Overlay>({
    filter: 'normal',
    outline: true,
    boxes: true,
    mirror: true,
  });

  // The draw loop and callbacks read these without restarting.
  const overlayRef = useRef(overlay);
  overlayRef.current = overlay;
  const aloudRef = useRef(aloud);
  aloudRef.current = aloud;

  const bySlug = useMemo(() => new Map(searchIndex.map((s) => [s.slug, s])), [searchIndex]);
  const bySlugRef = useRef(bySlug);
  bySlugRef.current = bySlug;

  const stop = useCallback(() => {
    attemptRef.current += 1;
    detectorRef.current?.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    frameRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setStatus('off');
    setHandsInView(false);
    setGuess(null);
    setAlternatives([]);
  }, []);

  useEffect(() => {
    const detector = new SignDetector({
      frame: (frame) => {
        frameRef.current = frame;
      },
      hands: setHandsInView,
      guess: ({ slug, others, sure }) => {
        const sign = bySlugRef.current.get(slug);
        if (!sign) return;
        const rest = others.flatMap((other) => bySlugRef.current.get(other) ?? []);
        if (!sure) {
          // Too close to call, so nothing is written until the signer picks one.
          setGuess(null);
          setAlternatives([sign, ...rest]);
          return;
        }
        setGuess(sign);
        setAlternatives(rest);
        setWords((prev) => [...prev, sign.word]);
        if (aloudRef.current) speak(sign.word);
      },
      error: (err) => {
        console.error('Sign detection stopped:', err);
        stop();
        setError('Sign detection stopped. Start the camera again.');
      },
    });
    detectorRef.current = detector;
    return stop;
  }, [stop]);

  useEffect(() => {
    if (detectorRef.current) detectorRef.current.threshold = threshold;
  }, [threshold]);

  const start = async (camera: Facing) => {
    stop();
    const attempt = attemptRef.current;
    const stale = () => attempt !== attemptRef.current;
    setError(null);
    setStatus('starting');

    let stream: MediaStream;
    try {
      if (!navigator.mediaDevices) throw new Error('Camera needs a secure connection');
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: camera, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
    } catch (err) {
      if (stale()) return;
      setError(cameraError(err));
      setStatus('off');
      return;
    }
    const video = videoRef.current;
    if (stale() || !video) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    streamRef.current = stream;
    video.srcObject = stream;
    await video.play().catch(() => undefined);
    if (stale()) return;
    setStatus('loading');
    setProgress(0);
    // Bring the picture and its buttons on screen together, above the floating bar.
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    cardRef.current?.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });

    try {
      await detectorRef.current?.start(video, (fraction) =>
        setProgress(Math.floor(fraction * 100))
      );
      if (!stale()) setStatus('on');
    } catch (err) {
      if (stale()) return;
      console.error('Sign detection did not start:', err);
      stop();
      setError('The sign detector did not load. Check your connection and try again.');
      if (await findNewVersion()) {
        setOutdated(true);
        setError('SignBridge has a new version. Reload the page to use the camera.');
      }
    }
  };

  const switchCamera = () => {
    const next: Facing = facing === 'user' ? 'environment' : 'user';
    setFacing(next);
    setOverlay((o) => ({ ...o, mirror: next === 'user' }));
    start(next);
  };

  const live = status === 'on' || status === 'loading';

  useEffect(() => {
    if (!live) return;
    const canvas = canvasRef.current;
    const video = videoRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !video || !ctx) return;
    let raf = 0;
    const draw = () => {
      if (video.readyState >= video.HAVE_CURRENT_DATA) {
        drawFrame(ctx, video, frameRef.current, overlayRef.current);
      }
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [live]);

  /** Picks one of the close signs, in place of the last word if one was guessed. */
  const pick = (sign: GSLSearchIndexItem) => {
    setWords((prev) => [...(guess ? prev.slice(0, -1) : prev), sign.word]);
    setAlternatives((prev) =>
      prev.flatMap((alt) => (alt.slug !== sign.slug ? alt : (guess ?? [])))
    );
    setGuess(sign);
    if (aloud && !guess) speak(sign.word);
  };

  const sentence = words.join(' ').toLowerCase();

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(sentence);
      showToast('Text copied');
    } catch {
      showToast('Could not copy the text', 'error');
    }
  };

  return (
    <>
      <p className="note prose">
        This compares your hands with the dictionary photos and their arrows. It often guesses
        wrong. Check each guess, and do not rely on it for anything important.
      </p>

      <div className="card" ref={cardRef}>
        <div className="camera on-dark">
          <video ref={videoRef} playsInline muted aria-hidden />
          <canvas
            ref={canvasRef}
            role="img"
            aria-label="Live camera view"
            style={{ display: live ? 'block' : 'none' }}
          />
          {!live && (
            <div className="camera-message">
              {error ? (
                <p className="lede" role="alert">
                  {error}
                </p>
              ) : (
                <p className="lede">
                  Sit in good light with your hands and face in view. Video never leaves this
                  device.
                  {` The first time, this downloads a ${detectorMegabytes} MB sign detector.`}
                </p>
              )}
              <button
                type="button"
                className="btn btn-lime"
                disabled={status === 'starting'}
                onClick={() => (outdated ? window.location.reload() : start(facing))}
              >
                <Camera size={20} aria-hidden />
                {outdated
                  ? 'Reload the page'
                  : status === 'starting'
                    ? 'Opening the camera'
                    : 'Start the camera'}
              </button>
            </div>
          )}
        </div>
        {live && (
          <div className="player-controls" style={{ background: 'var(--white)' }}>
            <p role="status">
              {status === 'loading'
                ? progress < 100
                  ? `Downloading the sign detector, ${progress}%`
                  : 'Starting the sign detector'
                : handsInView
                  ? 'Comparing your hands with the photos'
                  : 'Make one sign, then hold it'}
            </p>
            <div className="row push">
              <button
                type="button"
                className="btn btn-small"
                aria-expanded={showSettings}
                onClick={() => setShowSettings((s) => !s)}
              >
                <Settings2 size={18} aria-hidden />
                Settings
              </button>
              <button type="button" className="btn btn-small" onClick={switchCamera}>
                <SwitchCamera size={18} aria-hidden />
                <span className="wide-only">Other camera</span>
                <span className="phone-only">Flip</span>
              </button>
              <button type="button" className="btn btn-small btn-solid" onClick={stop}>
                <CameraOff size={18} aria-hidden />
                Stop
              </button>
            </div>
          </div>
        )}
        {live && showSettings && (
          <div className="camera-settings">
            <label>
              Picture
              <select
                className="field"
                value={overlay.filter}
                onChange={(e) => setOverlay({ ...overlay, filter: e.target.value as VideoFilter })}
              >
                {Object.entries(FILTERS).map(([id, f]) => (
                  <option key={id} value={id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>
            {(
              [
                ['outline', 'Draw my hands'],
                ['boxes', 'Show boxes'],
                ['mirror', 'Mirror the picture'],
              ] as const
            ).map(([key, label]) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={overlay[key]}
                  onChange={(e) => setOverlay({ ...overlay, [key]: e.target.checked })}
                />
                {label}
              </label>
            ))}
            <label>
              How sure before it guesses
              <input
                type="range"
                min="0.3"
                max="0.9"
                step="0.05"
                value={threshold}
                onChange={(e) => setThreshold(Number(e.target.value))}
              />
            </label>
          </div>
        )}
      </div>

      {(guess || alternatives.length > 0) && (
        <div className="guess card" aria-live="polite">
          {guess && (
            <>
              <SignPhoto sign={guess} alt="" eager />
              <div>
                <p>Did you sign this?</p>
                <h2 style={{ fontSize: 28 }}>{guess.word}</h2>
                <div className="word-links">
                  <Link className="link" to={`/dictionary/${guess.slug}`} target="_blank">
                    Open in dictionary<span className="sr-only"> (new tab)</span>
                  </Link>
                </div>
              </div>
            </>
          )}
          {alternatives.length > 0 && (
            <div className="guess-others">
              <p>{guess ? 'Or was it one of these?' : 'Which of these did you sign?'}</p>
              <div>
                {alternatives.map((alt) => (
                  <button key={alt.slug} type="button" className="card" onClick={() => pick(alt)}>
                    <SignPhoto sign={alt} alt="" eager />
                    <span>{alt.word}</span>
                  </button>
                ))}
              </div>
              {!guess && (
                <button
                  type="button"
                  className="btn btn-small none-of-these"
                  onClick={() => setAlternatives([])}
                >
                  None of these
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <section>
        <h2 style={{ fontSize: 24, marginBottom: 12 }}>What you signed</h2>
        <p className={words.length ? 'transcript' : 'quiet'}>
          {sentence || 'Guessed words will line up here.'}
        </p>
        <div className="row" style={{ marginTop: 16 }}>
          <button
            type="button"
            className="btn btn-small"
            disabled={!words.length}
            onClick={() => speak(sentence)}
          >
            <Volume2 size={18} aria-hidden />
            Say it aloud
          </button>
          <button type="button" className="btn btn-small" disabled={!words.length} onClick={copy}>
            <Copy size={18} aria-hidden />
            Copy
          </button>
          <button
            type="button"
            className="btn btn-small"
            disabled={!words.length}
            onClick={() => setWords((prev) => prev.slice(0, -1))}
          >
            <Delete size={18} aria-hidden />
            Remove last word
          </button>
          <button
            type="button"
            className="btn btn-small"
            disabled={!words.length}
            onClick={() => setWords([])}
          >
            Clear
          </button>
          <label className="row">
            <input type="checkbox" checked={aloud} onChange={(e) => setAloud(e.target.checked)} />
            Say each word as I sign
          </label>
        </div>
      </section>
    </>
  );
};

// ── Drawing ──────────────────────────────────────────────────────────────────

const HAND_LINES = [
  [0, 1, 2, 3, 4],
  [0, 5, 6, 7, 8],
  [5, 9, 10, 11, 12],
  [9, 13, 14, 15, 16],
  [13, 17, 18, 19, 20],
  [0, 17],
];

function drawFrame(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  frame: DetectorFrame | null,
  overlay: Overlay
): void {
  const { canvas } = ctx;
  const w = video.videoWidth || 640;
  const h = video.videoHeight || 480;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }

  ctx.save();
  if (overlay.mirror) {
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
  }
  ctx.filter = FILTERS[overlay.filter].css;
  ctx.drawImage(video, 0, 0, w, h);
  ctx.filter = 'none';
  if (frame && overlay.outline) {
    frame.hands.forEach((hand) => drawHand(ctx, hand, w, h));
  }
  ctx.restore();

  if (frame && overlay.boxes) {
    if (frame.person) {
      const { score, ...corners } = frame.person;
      drawBox(ctx, corners, `Person ${Math.round(score * 100)}%`, '#fff', w, h, overlay.mirror);
    }
    frame.hands.forEach((hand) => {
      const xs = hand.map((p) => p.x);
      const ys = hand.map((p) => p.y);
      const corners = {
        x1: Math.min(...xs) - 0.02,
        y1: Math.min(...ys) - 0.02,
        x2: Math.max(...xs) + 0.02,
        y2: Math.max(...ys) + 0.02,
      };
      drawBox(ctx, corners, 'Hand', '#88fd66', w, h, overlay.mirror);
    });
  }
}

function drawHand(ctx: CanvasRenderingContext2D, hand: Point[], w: number, h: number): void {
  if (hand.length < 21) return;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Green on a black edge stays visible on any skin tone, clothing or wall.
  for (const [color, width] of [
    ['#000', w / 130],
    ['#88fd66', w / 260],
  ] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    HAND_LINES.forEach((line) => {
      ctx.beginPath();
      line.forEach((i) => ctx.lineTo(hand[i].x * w, hand[i].y * h));
      ctx.stroke();
    });
  }
}

function drawBox(
  ctx: CanvasRenderingContext2D,
  box: { x1: number; y1: number; x2: number; y2: number },
  label: string,
  color: string,
  w: number,
  h: number,
  mirror: boolean
): void {
  const x = (mirror ? 1 - box.x2 : box.x1) * w;
  const y = box.y1 * h;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, w / 400);
  ctx.strokeRect(x, y, (box.x2 - box.x1) * w, (box.y2 - box.y1) * h);
  const size = Math.max(14, w / 60);
  ctx.font = `600 ${size}px sans-serif`;
  const width = ctx.measureText(label).width + size;
  ctx.fillStyle = color;
  ctx.fillRect(x, Math.max(0, y - size * 1.5), width, size * 1.5);
  ctx.fillStyle = '#000';
  ctx.fillText(label, x + size / 2, Math.max(size * 1.1, y - size * 0.4));
}
