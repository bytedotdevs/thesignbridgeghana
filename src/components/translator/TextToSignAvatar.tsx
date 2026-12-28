/**
 * Text or speech in, signs out.
 *
 * Looks up each word in the dictionary, then a drawn figure signs the words in
 * order beside their photos. Words that are not in the book are fingerspelled.
 * The figure only approximates the signs, so the photo is always shown too.
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Mic, MicOff, Pause, Play, RotateCcw, SkipBack, SkipForward } from 'lucide-react';
import { useDictionary } from '../../context/DictionaryContext';
import { Fingerspell, handSize, handSrc, hasHand } from '../common/Fingerspell';
import { SignPhoto } from '../common/SignPhoto';
import {
  buildAvatarRig,
  applyPoseToRig,
  buildSignSequence,
  interpolatePose,
  speakWord,
  NEUTRAL_POSE,
} from '../../services/avatarSigningService';
import type { AvatarRig, SignSequence, SignPose2D } from '../../services/avatarSigningService';
import {
  resolveSentenceVocabularies,
  parseNumberInput,
  type VocabularySuggestion,
} from '../../services/vocabularySuggestionService';

const getNeutralPose = () => NEUTRAL_POSE;

/** Shortest time a photo stays up at normal speed, long enough to copy it. */
const MIN_WORD_MS = 2400;

const SAMPLE_SENTENCES = [
  'Hello welcome friend',
  'Good morning Ghana',
  'Help doctor hospital',
  'Thank you brother sister',
];

export const TextToSignAvatar: React.FC<{ initialText?: string }> = ({ initialText }) => {
  const { searchIndex } = useDictionary();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const playerRef = useRef<HTMLDivElement>(null);
  const rigRef = useRef<AvatarRig | null>(null);
  const rafRef = useRef<number | null>(null);
  const recognitionRef = useRef<any>(null);
  const currentPoseRef = useRef<SignPose2D>(getNeutralPose());

  const [inputText, setInputText] = useState(initialText || SAMPLE_SENTENCES[0]);
  const [signSequences, setSignSequences] = useState<SignSequence[]>([]);
  const [currentWordIdx, setCurrentWordIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(true);
  const [showFigure, setShowFigure] = useState(true);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1.0);
  const speedRef = useRef<number>(1.0);
  useEffect(() => {
    speedRef.current = playbackSpeed;
  }, [playbackSpeed]);

  const [typoAlerts, setTypoAlerts] = useState<{ original: string; resolved: string }[]>([]);
  const [closeSuggestions, setCloseSuggestions] = useState<VocabularySuggestion[]>([]);

  // Animation state (ref to avoid stale closures)
  const playStateRef = useRef({
    isPlaying: false,
    sequenceIdx: 0,
    frameIdx: 0,
    frameProgress: 0,
    lastTime: 0,
  });
  const signSequencesRef = useRef<SignSequence[]>([]);

  // Keep ref in sync with state
  useEffect(() => {
    signSequencesRef.current = signSequences;
  }, [signSequences]);

  // ── 2D Canvas Setup ──────────────────────────────────────────────────────
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const updateSize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const w = Math.max(parent.clientWidth, 280);
      // Close to square, to sit level with the photo beside it
      const h = Math.round(Math.min(w * 0.9, 560));
      const density = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.style.width === `${w}px` && canvas.style.height === `${h}px`) return;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      canvas.width = Math.round(w * density);
      canvas.height = Math.round(h * density);

      // Rebuild rig with new dimensions
      const rig = buildAvatarRig(canvas);
      rigRef.current = rig;
      applyPoseToRig(rig, currentPoseRef.current || getNeutralPose());
    };

    updateSize();

    // Idle breathing & blinking animation that respects the current held sign pose
    let t = 0;
    const idle = () => {
      if (!playStateRef.current.isPlaying && rigRef.current) {
        t += 0.016;
        const basePose = currentPoseRef.current || getNeutralPose();
        const breathPose: SignPose2D = {
          ...basePose,
          torsoBend: (basePose.torsoBend || 0) + Math.sin(t * 0.8) * 0.008,
        };
        applyPoseToRig(rigRef.current, breathPose);
      }
      rafRef.current = requestAnimationFrame(idle);
    };
    idle();

    const ro = new ResizeObserver(updateSize);
    if (canvas.parentElement) ro.observe(canvas.parentElement);

    return () => {
      ro.disconnect();
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rigRef.current = null;
    };
  }, [showFigure]);

  useEffect(
    () => () => {
      playStateRef.current.isPlaying = false;
      recognitionRef.current?.stop();
      window.speechSynthesis?.cancel();
    },
    []
  );

  // ── Speech Recognition Support ──────────────────────────────────────────
  useEffect(() => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    setSpeechSupported(!!SpeechRecognition);
  }, []);

  // ── Compose Sign Sequence from Text (Typo & Context Aware) ──────────────
  const composeSequence = useCallback(
    (text: string) => {
      if (!searchIndex.length) return;
      const { words: resolvedWords, allSuggestions } = resolveSentenceVocabularies(text, searchIndex);

      const detectedTypos = resolvedWords
        .filter((w) => w.isTypo && w.resolved)
        .map((w) => ({
          original: w.original,
          resolved: w.resolved!.primaryWord,
        }));

      setTypoAlerts(detectedTypos);
      setCloseSuggestions(allSuggestions);

      const sequences: SignSequence[] = resolvedWords.map((rw) => {
        return buildSignSequence(rw.original, rw.resolved, searchIndex);
      });

      setSignSequences(sequences);
      signSequencesRef.current = sequences;
      setCurrentWordIdx(0);
      setIsPlaying(false);
      playStateRef.current = {
        isPlaying: false,
        sequenceIdx: 0,
        frameIdx: 0,
        frameProgress: 0,
        lastTime: 0,
      };

      // Set initial preview pose to frame 1 of first word (the sign itself)
      const previewPose = sequences[0]?.frames[1]?.pose || sequences[0]?.frames[0]?.pose || getNeutralPose();
      currentPoseRef.current = previewPose;
      if (rigRef.current) {
        applyPoseToRig(rigRef.current, previewPose);
      }
    },
    [searchIndex]
  );

  // Auto-compose on mount when dictionary is ready
  useEffect(() => {
    if (searchIndex.length > 0) {
      composeSequence(inputText);
    }
  }, [searchIndex]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Play Animation Loop ──────────────────────────────────────────────────
  const playAnimation = useCallback(() => {
    const ps = playStateRef.current;
    ps.isPlaying = true;
    ps.lastTime = performance.now();

    const animate = (now: number) => {
      if (!ps.isPlaying) return;
      const rig = rigRef.current;
      const seqs = signSequencesRef.current;
      const length = seqs[ps.sequenceIdx]?.duration ?? MIN_WORD_MS;
      const pace = Math.min(1, length / MIN_WORD_MS);
      const dt = (now - ps.lastTime) * (speedRef.current || 1.0) * pace;
      ps.lastTime = now;

      if (!seqs.length || ps.sequenceIdx >= seqs.length) {
        ps.isPlaying = false;
        // Rewind, so Play starts the sentence again.
        ps.sequenceIdx = 0;
        ps.frameIdx = 0;
        ps.frameProgress = 0;
        setIsPlaying(false);
        setCurrentWordIdx(0);
        // Return to neutral pose when finished
        currentPoseRef.current = getNeutralPose();
        if (rig) applyPoseToRig(rig, getNeutralPose());
        return;
      }

      const seq = seqs[ps.sequenceIdx];
      const frames = seq.frames;

      if (ps.frameIdx >= frames.length) {
        // Move to next word
        ps.sequenceIdx++;
        ps.frameIdx = 0;
        ps.frameProgress = 0;
        setCurrentWordIdx(ps.sequenceIdx);

        const nextSeq = seqs[ps.sequenceIdx];
        if (nextSeq && ttsEnabled) {
          speakWord(nextSeq.word);
        }
        requestAnimationFrame(animate);
        return;
      }

      const frame = frames[ps.frameIdx];
      ps.frameProgress += dt;

      if (ps.frameProgress >= frame.duration) {
        ps.frameIdx++;
        ps.frameProgress = 0;
        requestAnimationFrame(animate);
        return;
      }

      // Interpolate between current and next frame
      const nextFrame = frames[Math.min(ps.frameIdx + 1, frames.length - 1)];
      const t = Math.min(ps.frameProgress / frame.duration, 1);
      const easedT = easeInOutCubic(t);
      const interpolated = interpolatePose(frame.pose, nextFrame.pose, easedT);
      currentPoseRef.current = interpolated;
      if (rig) applyPoseToRig(rig, interpolated);

      requestAnimationFrame(animate);
    };

    // Speak first word
    if (signSequencesRef.current.length > 0 && ttsEnabled) {
      speakWord(signSequencesRef.current[0].word);
    }

    requestAnimationFrame(animate);
  }, [ttsEnabled]);

  const handlePlay = () => {
    if (isPlaying) {
      playStateRef.current.isPlaying = false;
      setIsPlaying(false);
      window.speechSynthesis?.cancel();
    } else {
      setIsPlaying(true);
      playAnimation();
    }
  };

  const handleRestart = () => {
    playStateRef.current = { isPlaying: false, sequenceIdx: 0, frameIdx: 0, frameProgress: 0, lastTime: 0 };
    setIsPlaying(false);
    setCurrentWordIdx(0);
    window.speechSynthesis?.cancel();
    currentPoseRef.current = getNeutralPose();
    if (rigRef.current) applyPoseToRig(rigRef.current, getNeutralPose());
  };

  const showWord = (index: number) => {
    setCurrentWordIdx(index);
    playStateRef.current.sequenceIdx = index;
    playStateRef.current.frameIdx = 0;
    playStateRef.current.frameProgress = 0;
    const preview = signSequences[index]?.frames[1];
    if (rigRef.current && preview) {
      currentPoseRef.current = preview.pose;
      applyPoseToRig(rigRef.current, preview.pose);
    }
  };

  // ── Speech Recognition ───────────────────────────────────────────────────
  const toggleListening = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    const recognition = new SpeechRecognition();
    recognitionRef.current = recognition;
    recognition.lang = 'en-US';
    recognition.continuous = false;
    recognition.interimResults = false;

    recognition.onresult = (e: any) => {
      const transcript = e.results[0][0].transcript;
      setInputText(transcript);
      composeSequence(transcript);
    };
    recognition.onend = () => setIsListening(false);
    recognition.onerror = () => setIsListening(false);

    recognition.start();
    setIsListening(true);
  };

  const handleSelectAndPlay = (text: string) => {
    setInputText(text);
    composeSequence(text);
    setIsPlaying(true);
    requestAnimationFrame(() => {
      // Bring the whole figure on screen, above the floating bar.
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      playerRef.current?.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
      playAnimation();
    });
  };

  const current = signSequences[currentWordIdx];

  return (
    <>
      <div>
        <form
          className="compose"
          onSubmit={(e) => {
            e.preventDefault();
            handleSelectAndPlay(inputText);
          }}
        >
          <input
            className="field"
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Type a sentence"
            aria-label="Sentence to sign"
          />
          <button type="submit" className="btn btn-solid" disabled={!inputText.trim()}>
            Sign it
          </button>
          {speechSupported && (
            <button
              type="button"
              className="btn"
              aria-pressed={isListening}
              aria-label={isListening ? 'Stop listening' : 'Speak instead'}
              onClick={toggleListening}
            >
              {isListening ? <MicOff size={20} aria-hidden /> : <Mic size={20} aria-hidden />}
            </button>
          )}
        </form>
        <div className="word-links samples" style={{ marginTop: 6 }}>
          {SAMPLE_SENTENCES.map((phrase) => (
            <button
              key={phrase}
              type="button"
              className="link"
              onClick={() => handleSelectAndPlay(phrase)}
            >
              {phrase}
            </button>
          ))}
        </div>
      </div>

      {typoAlerts.length > 0 && (
        <p className="note" role="status">
          {typoAlerts.map((t) => `“${t.original}” was read as “${t.resolved.toLowerCase()}”`).join('. ')}.
        </p>
      )}

      <div ref={playerRef} className={showFigure ? 'player raised with-figure' : 'player raised'}>
        {showFigure && (
          <div className="player-figure">
            <canvas
              ref={canvasRef}
              role="img"
              aria-label={current ? `Figure signing ${current.word}` : 'Signing figure'}
            />
          </div>
        )}
        {current && (
          <div className="player-photo" key={currentWordIdx}>
            <SequencePicture seq={current} />
          </div>
        )}
        <div className="player-side">
          {current && (
            <div className="player-text" aria-live="polite">
              <h2>{current.word.toUpperCase()}</h2>
              <SequenceText seq={current} />
            </div>
          )}
          <div className="player-controls">
            <button
              type="button"
              className="btn btn-solid"
              onClick={handlePlay}
              disabled={signSequences.length === 0}
            >
              {isPlaying ? <Pause size={20} aria-hidden /> : <Play size={20} aria-hidden />}
              {isPlaying ? 'Pause' : 'Play'}
            </button>
            <div className="row" style={{ gap: 0 }}>
              <button type="button" className="icon-btn" aria-label="Start again" onClick={handleRestart}>
                <RotateCcw size={20} aria-hidden />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label="Previous word"
                disabled={currentWordIdx === 0}
                onClick={() => showWord(currentWordIdx - 1)}
              >
                <SkipBack size={20} aria-hidden />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label="Next word"
                disabled={currentWordIdx >= signSequences.length - 1}
                onClick={() => showWord(currentWordIdx + 1)}
              >
                <SkipForward size={20} aria-hidden />
              </button>
            </div>
            <label className="row push">
              Speed
              <select
                className="field"
                style={{ width: 'auto' }}
                value={playbackSpeed}
                onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
              >
                <option value={0.5}>Very slow</option>
                <option value={0.75}>Slow</option>
                <option value={1}>Normal</option>
                <option value={1.5}>Fast</option>
              </select>
            </label>
            <label className="row">
              <input
                type="checkbox"
                checked={ttsEnabled}
                onChange={(e) => setTtsEnabled(e.target.checked)}
              />
              Say each word aloud
            </label>
            <label className="row">
              <input
                type="checkbox"
                checked={showFigure}
                onChange={(e) => setShowFigure(e.target.checked)}
              />
              Show the signing figure
            </label>
          </div>
        </div>
      </div>

      {signSequences.length > 1 && (
        <div className="word-strip" role="group" aria-label="Words in this sentence">
          {signSequences.map((seq, i) => (
            <button
              key={`${seq.word}-${i}`}
              type="button"
              className="card"
              aria-current={i === currentWordIdx || undefined}
              onClick={() => showWord(i)}
            >
              <SequencePicture seq={seq} />
              <span className="headword">{seq.word.toUpperCase()}</span>
            </button>
          ))}
        </div>
      )}

      {closeSuggestions.length > 0 && (
        <div>
          <h3>Close words in the dictionary</h3>
          <div className="word-links">
            {closeSuggestions.slice(0, 8).map((s) => (
              <button
                key={s.item.id}
                type="button"
                className="link"
                onClick={() => handleSelectAndPlay(s.item.primaryWord.toLowerCase())}
              >
                {s.item.primaryWord.toLowerCase()}
              </button>
            ))}
          </div>
        </div>
      )}

      <p className="quiet prose">
        {showFigure && 'The figure is a rough guide, so copy the photo when the two differ. '}
        The signs follow the order of your words. Ghanaian Sign Language has its own grammar, so a
        deaf signer may order them differently.
      </p>
    </>
  );
};

const numberKey = (word: string): string | null => {
  const value = parseNumberInput(word);
  return value !== null && hasHand(String(value)) ? String(value) : null;
};

const SequencePicture: React.FC<{ seq: SignSequence }> = ({ seq }) => {
  if (seq.sign) return <SignPhoto sign={seq.sign} alt="" eager />;
  const number = numberKey(seq.word);
  if (number) {
    const [width, height] = handSize(number);
    return (
      <span className="hand-box lime hand-stage">
        <img
          src={handSrc(number)}
          alt=""
          width={width}
          height={height}
          style={{ maxHeight: 190, height: '100%', objectFit: 'contain', margin: '0 auto' }}
        />
      </span>
    );
  }
  return (
    <span className="hand-box lime hand-stage">
      <Fingerspell text={seq.word} maxHeight={150} />
    </span>
  );
};

const SequenceText: React.FC<{ seq: SignSequence }> = ({ seq }) => {
  if (seq.sign) {
    return (
      <>
        <p>{seq.sign.definition}</p>
        <p>
          <Link className="link" to={`/dictionary/${seq.sign.slug}`}>
            Open in dictionary
          </Link>
        </p>
      </>
    );
  }
  if (parseNumberInput(seq.word) !== null) return <p>Number, from the dictionary’s number pages.</p>;
  return <p>Not in the dictionary, so it is spelled by hand.</p>;
};

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}
