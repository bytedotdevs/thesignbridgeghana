/**
 * Compares the hands in a camera frame with the hands in the dictionary photos.
 *
 * It uses the same readings as the signing figure (figures.json): the shape of
 * each hand, where it is beside the body, and the path its arrow shows. A frame
 * is measured the same way, and the signs with the most similar hands win.
 */

import { SHAPE_STEPS, along, type StoredArm } from './signingFigure';

export interface Point {
  x: number;
  y: number;
  z: number;
}

/** A hand's 21 points around its palm, in palm lengths, plus where the palm is. */
export interface HandPose {
  shape: Float32Array;
  x: number;
  y: number;
  size: number;
}

/** The signer's hands. `placed` is false if their body was not found. */
export interface SignPose {
  hands: HandPose[];
  placed: boolean;
}

interface SignHand {
  /** The hand in the photo and, when the photo shows it, how the sign ends. */
  shapes: Float32Array[];
  /** Places along the arrow, or just one when the hand stays still. */
  places: [number, number][];
}

export interface SignPhoto {
  slug: string;
  hands: SignHand[];
}

const PALM = [0, 5, 9, 13, 17];
/** Depth is the least reliable of the three readings. */
const DEPTH_WEIGHT = 0.35;
/** Fingertips tell signs apart, the palm barely does. */
const POINT_WEIGHTS = Array.from({ length: 21 }, (_, i) =>
  i === 0 || (i - 1) % 4 === 0 ? 0.6 : i % 4 === 0 ? 1.5 : 1
);
const WEIGHT_SUM = POINT_WEIGHTS.reduce((a, b) => a + b, 0);

const MISSING_HAND = 0.12;
/** Cost of each palm length out of place. Shoulders are 150 units apart, a palm about 32. */
const PALM_UNITS = 32;
const BETWEEN_HANDS = 0.16;
const BESIDE_BODY = 0.14;
const NO_BODY = 0.06;

/** Measures one hand. Points are fractions of a picture `aspect` times as wide as tall. */
export function measureHand(points: Point[], aspect: number): HandPose {
  let x = 0;
  let y = 0;
  let z = 0;
  for (const i of PALM) {
    x += (points[i].x * aspect) / PALM.length;
    y += points[i].y / PALM.length;
    z += (points[i].z * aspect) / PALM.length;
  }
  let size = 0;
  for (const i of PALM) {
    size +=
      Math.hypot(points[i].x * aspect - x, points[i].y - y, points[i].z * aspect - z) / PALM.length;
  }
  size = Math.max(size * 2, 1e-4);
  const shape = new Float32Array(63);
  points.forEach((p, i) => {
    shape[i * 3] = (p.x * aspect - x) / size;
    shape[i * 3 + 1] = (p.y - y) / size;
    shape[i * 3 + 2] = (p.z * aspect - z) / size;
  });
  return { shape, x, y, size };
}

// ── Where the hands are beside the body ──────────────────────────────────────

const NOSE = 0;
const LEFT_EAR = 3;
const RIGHT_EAR = 4;
const LEFT_SHOULDER = 5;
const RIGHT_SHOULDER = 6;
const SEEN = 0.5;
/** Usual sizes compared with the width between the shoulders. */
const PALM_SHARE = 0.214;
const NOSE_HEIGHT = 0.55;
const EAR_WIDTH = 0.5;
/** Middle of the figure's face, and how far around it counts as near the face. */
const FACE_Y = -88;

/**
 * Moves hands into the figure's units, where 0,0 is between the shoulders. Must
 * stay the same as `body` and `fig` in scripts/read_dictionary_photos.py.
 * `body` is YOLO's 17 body points as x, y and score, in the hands' own units.
 */
export function placeHands(hands: HandPose[], body: [number, number, number][] | null): SignPose {
  if (!body || !hands.length) return { hands, placed: false };
  const [nose, left, right] = [body[NOSE], body[LEFT_SHOULDER], body[RIGHT_SHOULDER]];
  const best = left[2] > right[2] ? left : right;
  if (best[2] <= SEEN) return { hands, placed: false };

  const palm = hands.reduce((sum, h) => sum + h.size, 0) / hands.length / PALM_SHARE;
  const widths: number[] = [];
  const bothSeen = left[2] > SEEN && right[2] > SEEN;
  if (bothSeen) widths.push(Math.hypot(left[0] - right[0], left[1] - right[1]));
  if (nose[2] > SEEN) widths.push((best[1] - nose[1]) / NOSE_HEIGHT);
  if (body[LEFT_EAR][2] > SEEN && body[RIGHT_EAR][2] > SEEN) {
    widths.push(Math.abs(body[LEFT_EAR][0] - body[RIGHT_EAR][0]) / EAR_WIDTH);
  }
  let width = widths.length ? Math.max(...widths) : palm;
  if (width < palm * 0.6) width = palm;

  const middle = bothSeen
    ? [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2]
    : [best[0] + (best === left ? -width / 2 : width / 2), best[1]];
  const units = 150 / width;
  const face = nose[2] > SEEN && [(nose[0] - middle[0]) * units, (nose[1] - middle[1]) * units];

  return {
    placed: true,
    hands: hands.map((hand) => {
      let x = (hand.x - middle[0]) * units;
      let y = (hand.y - middle[1]) * units;
      if (face) {
        // Near the face, the face matters more than the shoulders.
        const near = 1 - (Math.hypot(x - face[0], y - face[1]) - 45) / 110;
        const pull = Math.min(1, Math.max(0, near));
        x -= face[0] * pull;
        y += (FACE_Y - face[1]) * pull;
      }
      return { ...hand, x, y, size: hand.size * units };
    }),
  };
}

// ── Comparing ────────────────────────────────────────────────────────────────

/** The same pose seen in a mirror, for people who sign with the other hand. */
export const mirrorPose = (pose: SignPose): SignPose => ({
  ...pose,
  hands: pose.hands.map((hand) => ({
    ...hand,
    x: -hand.x,
    shape: hand.shape.map((v, i) => (i % 3 === 0 ? -v : v)),
  })),
});

function shapeDistance(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < 21; i++) {
    const dx = a[i * 3] - b[i * 3];
    const dy = a[i * 3 + 1] - b[i * 3 + 1];
    const dz = (a[i * 3 + 2] - b[i * 3 + 2]) * DEPTH_WEIGHT;
    sum += POINT_WEIGHTS[i] * Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
  return sum / WEIGHT_SUM;
}

/** Differences in place count up to a limit, since people stand and frame differently. */
const place = (dx: number, dy: number, limit: number) => Math.min(Math.hypot(dx, dy), limit);

/** How far the hands are from the sign's, at the closest moment of its movement. */
function placeDistance(pose: SignPose, sign: SignHand[], pairs: [number, number][]): number {
  const moments = Math.max(...pairs.map(([, j]) => sign[j].places.length));
  let best = Infinity;
  for (let m = 0; m < moments; m++) {
    const at = (j: number) => sign[j].places[Math.min(m, sign[j].places.length - 1)];
    let total = 0;
    for (const [i, j] of pairs) {
      const [x, y] = at(j);
      const hand = pose.hands[i];
      total += pose.placed
        ? (BESIDE_BODY * place((hand.x - x) / PALM_UNITS, (hand.y - y) / PALM_UNITS, 6)) /
          pairs.length
        : NO_BODY / pairs.length;
    }
    if (pairs.length === 2) {
      const [a, b] = pairs.map(([i]) => pose.hands[i]);
      const [p, q] = pairs.map(([, j]) => at(j));
      const size = (a.size + b.size) / 2;
      total +=
        BETWEEN_HANDS *
        place(
          (b.x - a.x) / size - (q[0] - p[0]) / PALM_UNITS,
          (b.y - a.y) / size - (q[1] - p[1]) / PALM_UNITS,
          2.5
        );
    }
    best = Math.min(best, total);
  }
  return best;
}

/** How different a pose and a sign are. 0 is identical, and above about 1 is unrelated. */
export function poseDistance(pose: SignPose, sign: SignHand[]): number {
  if (!pose.hands.length || !sign.length) return Infinity;
  const options: [number, number][][] = [];
  if (pose.hands.length === 2 && sign.length === 2) {
    options.push([[0, 0], [1, 1]], [[0, 1], [1, 0]]);
  } else {
    pose.hands.forEach((_, i) => sign.forEach((__, j) => options.push([[i, j]])));
  }
  const missing = MISSING_HAND * Math.abs(pose.hands.length - sign.length);
  return Math.min(
    ...options.map((pairs) => {
      const shapes = pairs.map(([i, j]) =>
        Math.min(...sign[j].shapes.map((s) => shapeDistance(pose.hands[i].shape, s)))
      );
      return (
        shapes.reduce((sum, d) => sum + d, 0) / pairs.length +
        placeDistance(pose, sign, pairs) +
        missing
      );
    })
  );
}

const unpackShape = (packed: string) =>
  Float32Array.from(
    new Int8Array(Uint8Array.from(atob(packed), (c) => c.charCodeAt(0)).buffer),
    (v) => v / SHAPE_STEPS
  );

const MOMENTS = 5;

export const unpackSign = ([slug, arms]: [string, StoredArm[]]): SignPhoto => ({
  slug,
  hands: arms.map(([, x, y, , shape, , path, end]) => ({
    shapes: [shape, ...(end ? [end] : [])].map(unpackShape),
    places: path
      ? Array.from({ length: MOMENTS }, (_, i): [number, number] => {
          const [dx, dy] = along(path, i / (MOMENTS - 1));
          return [x + dx, y + dy];
        })
      : [[x, y]],
  })),
});

export interface Match {
  slug: string;
  distance: number;
}

/** The closest signs to a pose, nearest first, trying both hands as the lead. */
export function closestSigns(pose: SignPose, signs: SignPhoto[], count: number): Match[] {
  if (!pose.hands.length) return [];
  const mirrored = mirrorPose(pose);
  return signs
    .map(({ slug, hands }) => ({
      slug,
      distance: Math.min(poseDistance(pose, hands), poseDistance(mirrored, hands) + 0.03),
    }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, count);
}
