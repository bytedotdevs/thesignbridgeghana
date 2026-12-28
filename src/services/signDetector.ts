/**
 * Camera sign guessing, all on the device.
 *
 * 1. YOLO finds the person signing, and the picture is cropped to them.
 * 2. MediaPipe finds the points of both hands, and the face, in that crop.
 * 3. The hands are compared with the hands in all the dictionary photos.
 *
 * The book has one still photo per sign, so movement is not compared and
 * results are guesses.
 */

import type { FaceDetector, HandLandmarker } from '@mediapipe/tasks-vision';
import type { PersonBox } from './personFinder.worker';
import {
  closestSigns,
  measureHand,
  unpackPose,
  type Match,
  type Point,
  type SignPose,
  type StoredPose,
} from './signMatcher';

const FILES = '/detector/';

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
}

type Progress = (fraction: number) => void;

// ── Loading ──────────────────────────────────────────────────────────────────

let sizes: Promise<Record<string, { size: number; transfer: number }>> | null = null;

const fileSizes = () => {
  sizes ??= fetch(`${FILES}files.json`).then((res) => {
    if (!res.ok) throw new Error('The sign detector did not load');
    return res.json();
  });
  sizes.catch(() => (sizes = null));
  return sizes;
};

/** Size of the first download, in megabytes. */
export const detectorMegabytes = async (): Promise<number> =>
  Math.round(Object.values(await fileSizes()).reduce((sum, f) => sum + f.transfer, 0) / 1e6);

/** Kept for the visit, so starting the camera again is quick. */
let downloads: Promise<Map<string, ArrayBuffer>> | null = null;

async function downloadAll(onProgress: Progress): Promise<Map<string, ArrayBuffer>> {
  const files = Object.entries(await fileSizes());
  const total = files.reduce((sum, [, f]) => sum + f.size, 0);
  let loaded = 0;
  const entries = await Promise.all(
    files.map(async ([name]): Promise<[string, ArrayBuffer]> => {
      const res = await fetch(FILES + name);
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

let signPhotos: Promise<{ slug: string; pose: SignPose }[]> | null = null;

const loadSignPhotos = () => {
  signPhotos ??= fetch('/data/dictionary/hand-poses.json')
    .then((res) => {
      if (!res.ok) throw new Error('The sign photos did not load');
      return res.json() as Promise<StoredPose[]>;
    })
    .then((stored) => stored.map((entry) => ({ slug: entry[0], pose: unpackPose(entry) })));
  signPhotos.catch(() => (signPhotos = null));
  return signPhotos;
};

/**
 * tasks-vision is pinned to 0.10.21 on purpose. Newer versions (1.2.0 and 1.5.0
 * were checked) send usage logs to Google, and this page promises privacy.
 */
async function loadTrackers(files: Map<string, ArrayBuffer>, runningMode: 'IMAGE' | 'VIDEO') {
  const { FaceDetector, HandLandmarker } = await import('@mediapipe/tasks-vision');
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
    // One after the other: both load through the same global script.
    const hands = await HandLandmarker.createFromOptions(fileset, {
      ...model('hand_landmarker.task'),
      numHands: 2,
      minHandDetectionConfidence: 0.3,
      minHandPresenceConfidence: 0.3,
      minTrackingConfidence: 0.4,
    });
    const face = await FaceDetector.createFromOptions(fileset, model('face_detector.tflite'));
    return { hands, face };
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
        model: files.get('yolox_nano.onnx'),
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
type FaceResult = ReturnType<FaceDetector['detect']>;

const toPicture = (result: HandResult, crop: Box): Point[][] =>
  result.landmarks.map((hand) =>
    hand.map((p) => ({ x: crop.x + p.x * crop.w, y: crop.y + p.y * crop.h, z: p.z * crop.w }))
  );

function faceIn(
  result: FaceResult,
  canvas: HTMLCanvasElement,
  crop: Box,
  aspect: number
): SignPose['face'] {
  const box = result.detections[0]?.boundingBox;
  if (!box) return null;
  return {
    x: (crop.x + ((box.originX + box.width / 2) / canvas.width) * crop.w) * aspect,
    y: crop.y + ((box.originY + box.height / 2) / canvas.height) * crop.h,
    size: (box.height / canvas.height) * crop.h,
  };
}

/**
 * Reads single pictures, for the scripts that prepare and check the photo data.
 * `findPerson` is off for the dictionary photos, which are already close-ups.
 */
export async function pictureReader() {
  const files = await downloadAll(() => undefined);
  const { hands, face } = await loadTrackers(files, 'IMAGE');
  const finder = new PersonFinder(files);
  await finder.ready;
  const canvas = document.createElement('canvas');
  return async (picture: ImageBitmap, findPerson: boolean): Promise<SignPose> => {
    const { width, height } = picture;
    const aspect = width / height;
    const people = findPerson ? await finder.find(await createImageBitmap(picture)) : [];
    const crop = cropAround(nearest(people));
    drawCrop(canvas, picture, width, height, crop);
    return {
      hands: toPicture(hands.detect(canvas), crop).map((hand) => measureHand(hand, aspect)),
      face: faceIn(face.detect(canvas), canvas, crop, aspect),
    };
  };
}

// ── Reading the camera ───────────────────────────────────────────────────────

const PERSON_EVERY_MS = 700;
const FACE_EVERY_MS = 200;
/** A guess needs this long, and this many readings, of the same hands. */
const WINDOW_MS = 1200;
const MIN_READINGS = 3;
/** Share of the readings that must have the sign among their closest. */
const MIN_SHARE = 0.6;
const CLOSEST = 6;
const HANDS_AWAY_MS = 400;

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

    // The tracker this replaced was kept offline under this name.
    if ('caches' in window) caches.delete('hand-tracker').catch(() => undefined);
    downloads ??= downloadAll(onProgress);
    downloads.catch(() => (downloads = null));
    const [files, signs] = await Promise.all([downloads, loadSignPhotos()]);
    if (stale()) return;
    const { hands, face } = await loadTrackers(files, 'VIDEO');
    if (stale()) {
      hands.close();
      face.close();
      return;
    }
    const finder = new PersonFinder(files);
    this.close = () => {
      hands.close();
      face.close();
      finder.close();
    };

    const canvas = document.createElement('canvas');
    let person: PersonBox | null = null;
    let crop = WHOLE;
    let facePose: SignPose['face'] = null;
    let personAt = -Infinity;
    let faceAt = -Infinity;
    let handsAt = -Infinity;
    let readings: { at: number; matches: Match[] }[] = [];
    let lastGuess = '';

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
      if (now - faceAt > FACE_EVERY_MS) {
        faceAt = now;
        facePose = faceIn(face.detectForVideo(canvas, now), canvas, crop, aspect);
      }
      this.on.frame({ hands: found, person });

      if (!found.length) {
        if (now - handsAt > HANDS_AWAY_MS) {
          // Lowering the hands ends a word, so the same sign can be made again.
          readings = [];
          lastGuess = '';
          this.on.hands(false);
        }
        return;
      }
      handsAt = now;
      this.on.hands(true);
      const pose = { hands: found.map((hand) => measureHand(hand, aspect)), face: facePose };
      readings.push({ at: now, matches: closestSigns(pose, signs, CLOSEST) });
      readings = readings.filter((r) => now - r.at < WINDOW_MS);

      const ranked = vote(readings, this.threshold);
      if (ranked.length && ranked[0] !== lastGuess) {
        lastGuess = ranked[0];
        this.on.guess({ slug: ranked[0], others: ranked.slice(1, 4) });
        readings = [];
      }
    };

    // Rests as long as each reading took, so the page stays smooth on slow phones.
    let restUntil = 0;
    const step = () => {
      if (stale()) return;
      try {
        const start = performance.now();
        if (
          start >= restUntil &&
          video.readyState >= video.HAVE_CURRENT_DATA &&
          video.videoWidth
        ) {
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

/** Signs that stayed among the closest across the readings, best first. */
function vote(readings: { at: number; matches: Match[] }[], threshold: number): string[] {
  if (readings.length < MIN_READINGS) return [];
  if (readings[readings.length - 1].at - readings[0].at < WINDOW_MS * 0.6) return [];
  const tally = new Map<string, { count: number; best: number; sum: number }>();
  for (const { matches } of readings) {
    for (const match of matches) {
      const entry = tally.get(match.slug) ?? { count: 0, best: 0, sum: 0 };
      const sure = sureness(match);
      entry.count += 1;
      entry.best = Math.max(entry.best, sure);
      entry.sum += sure;
      tally.set(match.slug, entry);
    }
  }
  const ranked = [...tally].sort((a, b) => b[1].sum - a[1].sum);
  const [, top] = ranked[0];
  if (top.count / readings.length < MIN_SHARE || top.best < threshold) return [];
  return ranked.map(([slug]) => slug);
}
