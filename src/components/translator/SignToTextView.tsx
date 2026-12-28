/**
 * Camera in, words out.
 *
 * Shows the live camera with the tracked hand drawn over it, and offers the
 * closest dictionary signs as guesses the person can accept, swap or undo.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Camera, CameraOff, Copy, Delete, Settings2, SwitchCamera, Volume2 } from 'lucide-react';
import { useDictionary } from '../../context/DictionaryContext';
import { useFavorites } from '../../context/FavoritesContext';
import { SignPhoto } from '../common/SignPhoto';
import {
  gestureRecognitionService,
  trackerMegabytes,
  AlternativeMatch,
  DetectionBox,
  DetectingState,
  GestureFrame,
  LandmarkPoint,
  VideoFilter,
} from '../../services/gestureRecognitionService';
import { GSLSearchIndexItem } from '../../types/dictionary';

type Status = 'off' | 'starting' | 'loading' | 'on';
type Facing = 'user' | 'environment';

interface Overlay {
  filter: VideoFilter;
  outline: boolean;
  boxes: boolean;
  mirror: boolean;
}

const FILTERS: Record<VideoFilter, { label: string; css: string }> = {
  normal: { label: 'Normal', css: 'none' },
  'high-contrast': { label: 'High contrast', css: 'contrast(160%) brightness(110%) saturate(140%)' },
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
  const frameRef = useRef<GestureFrame | null>(null);
  const attemptRef = useRef(0);

  const [status, setStatus] = useState<Status>('off');
  const [progress, setProgress] = useState(0);
  const [megabytes, setMegabytes] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [facing, setFacing] = useState<Facing>('user');
  const [detecting, setDetecting] = useState<DetectingState>('idle');
  const [guess, setGuess] = useState<GSLSearchIndexItem | null>(null);
  const [alternatives, setAlternatives] = useState<AlternativeMatch[]>([]);
  const [words, setWords] = useState<string[]>([]);
  const [aloud, setAloud] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [threshold, setThreshold] = useState(0.55);
  const [overlay, setOverlay] = useState<Overlay>({
    filter: 'normal',
    outline: true,
    boxes: false,
    mirror: true,
  });

  // The draw loop and callbacks read these without restarting.
  const overlayRef = useRef(overlay);
  overlayRef.current = overlay;
  const aloudRef = useRef(aloud);
  aloudRef.current = aloud;

  useEffect(() => {
    if (searchIndex.length > 0) gestureRecognitionService.initialize(searchIndex);
  }, [searchIndex]);

  useEffect(() => gestureRecognitionService.setConfidenceThreshold(threshold), [threshold]);

  const stop = useCallback(() => {
    attemptRef.current += 1;
    gestureRecognitionService.stopCamera();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    frameRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setStatus('off');
    setDetecting('idle');
    setGuess(null);
    setAlternatives([]);
  }, []);

  useEffect(() => stop, [stop]);

  useEffect(() => {
    trackerMegabytes().then(setMegabytes).catch(() => undefined);
  }, []);

  useEffect(() => {
    const offResult = gestureRecognitionService.onRecognition((result) => {
      if (!result.matchedSign) return;
      setGuess(result.matchedSign);
      setAlternatives(result.alternatives ?? []);
      if (result.isNewWord) {
        setWords((prev) => [...prev, result.word]);
        if (aloudRef.current) speak(result.word);
      }
    });
    const offFrame = gestureRecognitionService.onFrame((frame) => {
      frameRef.current = frame;
    });
    const offState = gestureRecognitionService.onDetectingState((state) => {
      setDetecting(state);
      if (state === 'error') {
        stop();
        setError('Hand tracking stopped. Start the camera again.');
      }
    });
    return () => {
      offResult();
      offFrame();
      offState();
    };
  }, [stop]);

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

    try {
      await gestureRecognitionService.startFromVideo(video, (fraction) =>
        setProgress(Math.floor(fraction * 100))
      );
      if (!stale()) setStatus('on');
    } catch (err) {
      if (stale()) return;
      console.error('Hand tracking did not start:', err);
      stop();
      setError(
        'The hand tracker did not load. Check your connection and try again.'
      );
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

  const useAlternative = (alt: AlternativeMatch) => {
    setWords((prev) => [...prev.slice(0, -1), alt.word]);
    if (alt.matchedSign) setGuess(alt.matchedSign);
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
        This is an early experiment and it often guesses wrong. Compare each guess with the photo,
        and do not rely on it for anything important.
      </p>

      <div className="card">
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
                  {megabytes && ` The first time, this downloads a ${megabytes} MB hand tracker.`}
                </p>
              )}
              <button
                type="button"
                className="btn btn-lime"
                disabled={status === 'starting'}
                onClick={() => start(facing)}
              >
                <Camera size={20} aria-hidden />
                {status === 'starting' ? 'Opening the camera' : 'Start the camera'}
              </button>
            </div>
          )}
        </div>
        {live && (
          <div className="player-controls" style={{ background: 'var(--white)' }}>
            <p role="status">
              {status === 'loading'
                ? progress < 100
                  ? `Downloading the hand tracker, ${progress}%`
                  : 'Starting the hand tracker'
                : detecting === 'idle'
                  ? 'Show one sign and hold it'
                  : 'Reading your hands'}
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
                Other camera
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

      {guess && (
        <div className="guess card" aria-live="polite">
          <SignPhoto sign={guess} alt="" eager />
          <div>
            <p>Did you sign this?</p>
            <h2 style={{ fontSize: 28 }}>{guess.word}</h2>
            <div className="word-links">
              <Link className="link" to={`/dictionary/${guess.slug}`} target="_blank">
                Open in dictionary<span className="sr-only"> (new tab)</span>
              </Link>
              {alternatives.map((alt) => (
                <button
                  key={alt.word}
                  type="button"
                  className="link"
                  onClick={() => useAlternative(alt)}
                >
                  No, {alt.word.toLowerCase()}
                </button>
              ))}
            </div>
          </div>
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
  frame: GestureFrame | null,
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
    drawHand(ctx, frame.leftHand, w, h);
    drawHand(ctx, frame.rightHand, w, h);
  }
  ctx.restore();

  if (frame && overlay.boxes) {
    frame.boxes.forEach((box) => drawBox(ctx, box, w, h, overlay.mirror));
  }
}

function drawHand(ctx: CanvasRenderingContext2D, hand: LandmarkPoint[], w: number, h: number): void {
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
  box: DetectionBox,
  w: number,
  h: number,
  mirror: boolean
): void {
  const x = (mirror ? 1 - box.x2 : box.x1) * w;
  const y = box.y1 * h;
  ctx.strokeStyle = box.color;
  ctx.lineWidth = Math.max(2, w / 400);
  ctx.strokeRect(x, y, (box.x2 - box.x1) * w, (box.y2 - box.y1) * h);
  const size = Math.max(14, w / 60);
  ctx.font = `600 ${size}px sans-serif`;
  const width = ctx.measureText(box.className).width + size;
  ctx.fillStyle = box.color;
  ctx.fillRect(x, Math.max(0, y - size * 1.5), width, size * 1.5);
  ctx.fillStyle = '#000';
  ctx.fillText(box.className, x + size / 2, Math.max(size * 1.1, y - size * 0.4));
}
