/**
 * Camera sign guessing, all on the device.
 *
 * 1. YOLO finds the person signing, their shoulders and their face, and the
 *    picture is cropped to them.
 * 2. MediaPipe finds the points of both hands in that crop.
 * 3. The hands are compared with every sign's hands and places.
 * 4. When the hands hold, drop or have moved for long enough, their whole path is
 *    compared with the arrows too, and that gives the guess.
 *
 * The book has one still photo per sign, so results are guesses.
 */

import type { HandLandmarker } from '@mediapipe/tasks-vision';
import { dictionaryService } from './dictionaryService';
import type { PersonBox } from './personFinder.worker';
import {
  closestToReadings,
  compareWithAll,
  hasChanged,
  measureHand,
  placeHands,
  unpackSign,
  type Match,
  type Point,
  type Reading,
  type SignPhoto,
  type SignPose,
} from './signMatcher';

const { base: FILES, sizes: SIZES } = __DETECTOR__;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const WHOLE: Box = { x: 0, y: 0, w: 1, h: 1 };

export interface DetectorFrame {
  /** 21 points per hand, as fractions of the whole picture. */
  hands: Point[][];
  person: PersonBox | null;
}

export interface Guess {
  slug: string;
  /** The next closest signs. */
  others: string[];
  /** False when another sign is almost as close, so the signer should choose. */
  sure: boolean;
}

type Progress = (fraction: number) => void;

// ── Loading ──────────────────────────────────────────────────────────────────

/** Size of the first download, in megabytes. */
export const detectorMegabytes = Math.round(
  Object.values(SIZES).reduce((sum, f) => sum + f.transfer, 0) / 1e6
);

/** Kept for the visit, so starting the camera again is quick. */
let downloads: Promise<Map<string, ArrayBuffer>> | null = null;

async function downloadAll(onProgress: Progress): Promise<Map<string, ArrayBuffer>> {
  const files = Object.entries(SIZES);
  const total = files.reduce((sum, [, f]) => sum + f.size, 0);
  let loaded = 0;
  const entries = await Promise.all(
    files.map(async ([name]): Promise<[string, ArrayBuffer]> => {
      // One more try, since phone connections drop. Files that arrived are kept.
      const res = await fetch(FILES + name).catch(() => fetch(FILES + name));
      if (!res.ok || !res.body) throw new Error('The sign detector did not load');
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.length;
        onProgress(Math.min(1, loaded / total));
      }
      return [name, await new Blob(chunks as BlobPart[]).arrayBuffer()];
    })
  );
  return new Map(entries);
}

/** Frees the space older versions of the camera took on this device. */
async function dropOldFiles() {
  if (!('caches' in window)) return;
  await Promise.all(['hand-tracker', 'sign-detector'].map((name) => caches.delete(name)));
  const kept = await caches.open('sign-detector-files');
  for (const request of await kept.keys()) {
    if (!new URL(request.url).pathname.startsWith(FILES)) await kept.delete(request);
  }
}

let signPhotos: Promise<SignPhoto[]> | null = null;

const loadSignPhotos = () => {
  signPhotos ??= dictionaryService.getFigures().then((data) => data.signs.map(unpackSign));
  signPhotos.catch(() => (signPhotos = null));
  return signPhotos;
};

/**
 * tasks-vision is pinned to 0.10.21 on purpose. Newer versions (1.2.0 and 1.5.0
 * were checked) send usage logs to Google, and this page promises privacy.
 */
async function loadHandTracker(files: Map<string, ArrayBuffer>, runningMode: 'IMAGE' | 'VIDEO') {
  const { HandLandmarker } = await import('@mediapipe/tasks-vision');
  const wasm = URL.createObjectURL(
    new Blob([files.get('vision_wasm_internal.wasm')!], { type: 'application/wasm' })
  );
  const fileset = {
    wasmLoaderPath: `${FILES}vision_wasm_internal.js`,
    wasmBinaryPath: wasm,
  };
  const model = (name: string) => ({
    baseOptions: { modelAssetBuffer: new Uint8Array(files.get(name)!), delegate: 'CPU' as const },
    runningMode,
  });
  try {
    return await HandLandmarker.createFromOptions(fileset, {
      ...model('hand_landmarker.task'),
      numHands: 2,
      minHandDetectionConfidence: 0.3,
      minHandPresenceConfidence: 0.3,
      minTrackingConfidence: 0.4,
    });
  } finally {
    URL.revokeObjectURL(wasm);
  }
}

/** YOLO, one picture at a time. Without it the whole picture is searched. */
class PersonFinder {
  private worker = new Worker(new URL('./personFinder.worker.ts', import.meta.url), {
    type: 'module',
  });
  private waiting: ((people: PersonBox[]) => void) | null = null;
  readonly ready: Promise<void>;
  busy = true;

  constructor(files: Map<string, ArrayBuffer>) {
    this.ready = new Promise((resolve, reject) => {
      this.worker.onmessage = ({ data }) => {
        if (data.error) {
          // Stays busy, so a device that cannot run it is not asked again.
          console.error('Finding the signer failed:', data.error);
          reject(new Error(data.error));
        } else {
          this.busy = false;
          if (data.ready) resolve();
        }
        this.waiting?.(data.people ?? []);
        this.waiting = null;
      };
      this.worker.onerror = () => reject(new Error('The person finder did not start'));
    });
    // The camera still works without it, so a failure is not passed on.
    this.ready.catch(() => undefined);
    this.worker.postMessage({
      load: {
        wasm: files.get('ort-wasm-simd-threaded.wasm'),
        model: files.get('yolo11n-pose.onnx'),
        loader: new URL(`${FILES}ort-wasm-simd-threaded.mjs`, location.href).href,
      },
    });
  }

  find(picture: ImageBitmap): Promise<PersonBox[]> {
    this.busy = true;
    return new Promise((resolve) => {
      this.waiting = resolve;
      this.worker.postMessage({ picture }, [picture]);
    });
  }

  close() {
    this.worker.terminate();
    this.waiting?.([]);
  }
}

// ── Reading one picture ──────────────────────────────────────────────────────

const CROP_SIDE = 640;

/** The nearest person is the one signing. */
const nearest = (people: PersonBox[]): PersonBox | null =>
  people.reduce<PersonBox | null>((best, p) => {
    const area = (b: PersonBox) => (b.x2 - b.x1) * (b.y2 - b.y1);
    return !best || area(p) > area(best) ? p : best;
  }, null);

/** A person's box with room at the sides for their arms. */
function cropAround(person: PersonBox | null): Box {
  if (!person) return WHOLE;
  const px = (person.x2 - person.x1) * 0.2;
  const py = (person.y2 - person.y1) * 0.1;
  const x = Math.max(0, person.x1 - px);
  const y = Math.max(0, person.y1 - py);
  return { x, y, w: Math.min(1, person.x2 + px) - x, h: Math.min(1, person.y2 + py) - y };
}

/** How much two boxes overlap, from 0 to 1. */
function overlap(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / (a.w * a.h + b.w * b.h - w * h);
}

function drawCrop(
  canvas: HTMLCanvasElement,
  source: CanvasImageSource,
  width: number,
  height: number,
  crop: Box
) {
  const scale = Math.min(1, CROP_SIDE / Math.max(crop.w * width, crop.h * height));
  canvas.width = Math.max(1, Math.round(crop.w * width * scale));
  canvas.height = Math.max(1, Math.round(crop.h * height * scale));
  canvas
    .getContext('2d')!
    .drawImage(
      source,
      crop.x * width,
      crop.y * height,
      crop.w * width,
      crop.h * height,
      0,
      0,
      canvas.width,
      canvas.height
    );
}

type HandResult = ReturnType<HandLandmarker['detect']>;

const toPicture = (result: HandResult, crop: Box): Point[][] =>
  result.landmarks.map((hand) =>
    hand.map((p) => ({ x: crop.x + p.x * crop.w, y: crop.y + p.y * crop.h, z: p.z * crop.w }))
  );

/** The signer's body points in the same units as measured hands. */
const bodyOf = (person: PersonBox | null, aspect: number) =>
  person && person.body.map(([x, y, score]): [number, number, number] => [x * aspect, y, score]);

/**
 * Reads single pictures, for the script that checks how often signs are found.
 */
export async function pictureReader() {
  const files = await downloadAll(() => undefined);
  const hands = await loadHandTracker(files, 'IMAGE');
  const finder = new PersonFinder(files);
  await finder.ready;
  const canvas = document.createElement('canvas');
  return async (picture: ImageBitmap): Promise<SignPose> => {
    const { width, height } = picture;
    const aspect = width / height;
    const person = nearest(await finder.find(await createImageBitmap(picture)));
    const crop = cropAround(person);
    drawCrop(canvas, picture, width, height, crop);
    const found = toPicture(hands.detect(canvas), crop).map((hand) => measureHand(hand, aspect));
    return placeHands(found, bodyOf(person, aspect));
  };
}

// ── Reading the camera ───────────────────────────────────────────────────────

const PERSON_EVERY_MS = 500;
/** A sign is read from when the hands appear, or move on, for at most this long. */
const LONGEST_SIGN_MS = 2600;
const SHORTEST_SIGN_MS = 700;
const MIN_READINGS = 4;
/** Hands that hold this long have finished the sign. */
const HOLD_MS = 500;
/** Moving signs may never hold, so they are guessed after this long. */
const GUESS_BY_MS = 2200;
const HANDS_AWAY_MS = 400;
/** How much closer than the next sign the best one must be. In tests about 9 in 10 were then right. */
const CLEARLY_CLOSER = 0.04;

const sureness = (match: Match) => 1 - match.distance * 0.75;

export class SignDetector {
  /** How sure it must be before it guesses, from 0 to 1. */
  threshold = 0.55;

  private run = 0;
  private close: () => void = () => undefined;

  constructor(
    private on: {
      frame: (frame: DetectorFrame | null) => void;
      guess: (guess: Guess) => void;
      hands: (inView: boolean) => void;
      error: (err: unknown) => void;
    }
  ) {}

  /** Starts reading a playing video. Rejects if a part does not load, so the page can say so. */
  async start(video: HTMLVideoElement, onProgress: Progress): Promise<void> {
    this.stop();
    const run = this.run;
    const stale = () => run !== this.run;

    dropOldFiles().catch(() => undefined);
    downloads ??= downloadAll(onProgress);
    downloads.catch(() => (downloads = null));
    const [files, signs] = await Promise.all([downloads, loadSignPhotos()]);
    if (stale()) return;
    const hands = await loadHandTracker(files, 'VIDEO');
    if (stale()) {
      hands.close();
      return;
    }
    const finder = new PersonFinder(files);
    this.close = () => {
      hands.close();
      finder.close();
    };

    const canvas = document.createElement('canvas');
    let person: PersonBox | null = null;
    let crop = WHOLE;
    let personAt = -Infinity;
    let handsAt = -Infinity;
    let readings: Reading[] = [];
    let lastGuess = '';
    /** The hands as they were guessed. Nothing new is read until they change. */
    let held: SignPose | null = null;

    const guess = () => {
      const matches = guessFrom(readings, signs, this.threshold);
      const [best, next] = matches;
      const last = readings[readings.length - 1];
      if (!best) return;
      held = last.pose;
      readings = [];
      if (best.slug === lastGuess) return;
      lastGuess = best.slug;
      this.on.guess({
        slug: best.slug,
        others: matches.slice(1).map((m) => m.slug),
        sure: next.distance - best.distance >= CLEARLY_CLOSER,
      });
    };

    const findPerson = async () => {
      personAt = performance.now();
      const people = await finder.find(await createImageBitmap(video));
      if (stale()) return;
      person = nearest(people);
      const next = cropAround(person);
      // Small shifts are ignored, so the hand tracker keeps its place.
      if (overlap(next, crop) < 0.8) crop = next;
    };

    const read = () => {
      const now = performance.now();
      const { videoWidth: width, videoHeight: height } = video;
      const aspect = width / height;
      if (!finder.busy && now - personAt > PERSON_EVERY_MS) {
        findPerson().catch((err) => console.error('Finding the signer failed:', err));
      }

      drawCrop(canvas, video, width, height, crop);
      const found = toPicture(hands.detectForVideo(canvas, now), crop);
      this.on.frame({ hands: found, person });

      if (!found.length) {
        if (now - handsAt > HANDS_AWAY_MS) {
          // Lowering the hands ends a word, so the same sign can be made again.
          if (!held) guess();
          readings = [];
          lastGuess = '';
          held = null;
          this.on.hands(false);
        }
        return;
      }
      handsAt = now;
      this.on.hands(true);
      const measured = found.map((hand) => measureHand(hand, aspect));
      const pose = placeHands(measured, bodyOf(person, aspect));
      if (held && !hasChanged(held, pose)) return;
      held = null;
      readings.push({ at: now, pose, distances: compareWithAll(pose, signs) });
      readings = readings.filter((r) => now - r.at < LONGEST_SIGN_MS);
      if (now - readings[0].at >= GUESS_BY_MS || isHolding(readings)) guess();
    };

    // Rests as long as each reading took, so the page stays smooth on slow phones.
    let restUntil = 0;
    const step = () => {
      if (stale()) return;
      try {
        const start = performance.now();
        if (start >= restUntil && video.readyState >= video.HAVE_CURRENT_DATA && video.videoWidth) {
          read();
          const end = performance.now();
          restUntil = end + Math.min(end - start, 250);
        }
        requestAnimationFrame(step);
      } catch (err) {
        this.stop();
        this.on.error(err);
      }
    };
    requestAnimationFrame(step);
  }

  stop(): void {
    this.run += 1;
    this.close();
    this.close = () => undefined;
    this.on.frame(null);
  }
}

/** The closest signs to a finished sign, or none if it is too short or too unlike them all. */
function guessFrom(readings: Reading[], signs: SignPhoto[], threshold: number): Match[] {
  if (readings.length < MIN_READINGS) return [];
  if (readings[readings.length - 1].at - readings[0].at < SHORTEST_SIGN_MS) return [];
  const matches = closestToReadings(readings, signs, 4);
  return sureness(matches[0]) < threshold ? [] : matches;
}

/** Whether the hands have kept still since HOLD_MS ago. */
function isHolding(readings: Reading[]): boolean {
  const last = readings[readings.length - 1];
  const recent = readings.filter((r) => last.at - r.at <= HOLD_MS);
  if (recent.length === readings.length) return false;
  return recent.every((r) => !hasChanged(r.pose, last.pose));
}
