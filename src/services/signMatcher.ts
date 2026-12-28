/**
 * Compares the hands in a camera frame with the hands in the dictionary photos.
 *
 * Every photo's hand points are read once, by scripts/read_sign_photos.mjs, and
 * kept in public/data/dictionary/hand-poses.json. A frame is measured the same
 * way, and the photos with the most similar hands win. It compares still poses
 * only, so signs that differ just in their movement cannot be told apart.
 */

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

export interface SignPose {
  hands: HandPose[];
  /** Middle and height of the face, if one is in view. */
  face: { x: number; y: number; size: number } | null;
}

/** Slug, hands as [x, y, size, shape in base64], and the face. */
export type StoredPose = [string, [number, number, number, string][], [number, number, number] | null];

/** Steps per palm length in the stored shapes. */
export const SHAPE_STEPS = 40;

const PALM = [0, 5, 9, 13, 17];
/** Depth is the least reliable of the three readings. */
const DEPTH_WEIGHT = 0.35;
/** Fingertips tell signs apart, the palm barely does. */
const POINT_WEIGHTS = Array.from({ length: 21 }, (_, i) =>
  i === 0 || (i - 1) % 4 === 0 ? 0.6 : i % 4 === 0 ? 1.5 : 1
);
const WEIGHT_SUM = POINT_WEIGHTS.reduce((a, b) => a + b, 0);

const MISSING_HAND = 0.45;
const BETWEEN_HANDS = 0.16;
const FROM_FACE = 0.22;
const NO_FACE = 0.06;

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

/** The same pose seen in a mirror, for people who sign with the other hand. */
export function mirrorPose(pose: SignPose): SignPose {
  return {
    hands: pose.hands.map((hand) => ({
      ...hand,
      x: -hand.x,
      shape: hand.shape.map((v, i) => (i % 3 === 0 ? -v : v)),
    })),
    face: pose.face && { ...pose.face, x: -pose.face.x },
  };
}

function shapeDistance(a: HandPose, b: HandPose): number {
  let sum = 0;
  for (let i = 0; i < 21; i++) {
    const dx = a.shape[i * 3] - b.shape[i * 3];
    const dy = a.shape[i * 3 + 1] - b.shape[i * 3 + 1];
    const dz = (a.shape[i * 3 + 2] - b.shape[i * 3 + 2]) * DEPTH_WEIGHT;
    sum += POINT_WEIGHTS[i] * Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
  return sum / WEIGHT_SUM;
}

/** Differences in place count up to a limit, since people stand and frame differently. */
const place = (ax: number, ay: number, bx: number, by: number) =>
  Math.min(Math.hypot(ax - bx, ay - by), 2.5);

function pairDistance(a: SignPose, b: SignPose, pairs: [number, number][]): number {
  let total = 0;
  for (const [i, j] of pairs) {
    total += shapeDistance(a.hands[i], b.hands[j]) / pairs.length;
    if (a.face && b.face) {
      const [p, q] = [a.hands[i], b.hands[j]];
      total +=
        (FROM_FACE *
          place(
            (p.x - a.face.x) / a.face.size,
            (p.y - a.face.y) / a.face.size,
            (q.x - b.face.x) / b.face.size,
            (q.y - b.face.y) / b.face.size
          )) /
        pairs.length;
    } else {
      total += NO_FACE / pairs.length;
    }
  }
  if (pairs.length === 2) {
    const gap = (pose: SignPose, from: number, to: number) => {
      const size = (pose.hands[0].size + pose.hands[1].size) / 2;
      return [
        (pose.hands[to].x - pose.hands[from].x) / size,
        (pose.hands[to].y - pose.hands[from].y) / size,
      ];
    };
    const [ax, ay] = gap(a, pairs[0][0], pairs[1][0]);
    const [bx, by] = gap(b, pairs[0][1], pairs[1][1]);
    total += BETWEEN_HANDS * place(ax, ay, bx, by);
  }
  return total + MISSING_HAND * Math.abs(a.hands.length - b.hands.length);
}

/** How different two poses are. 0 is identical, and above about 1 is unrelated. */
export function poseDistance(a: SignPose, b: SignPose): number {
  if (!a.hands.length || !b.hands.length) return Infinity;
  const options: [number, number][][] = [];
  if (a.hands.length === 2 && b.hands.length === 2) {
    options.push([[0, 0], [1, 1]], [[0, 1], [1, 0]]);
  } else {
    a.hands.forEach((_, i) => b.hands.forEach((__, j) => options.push([[i, j]])));
  }
  return Math.min(...options.map((pairs) => pairDistance(a, b, pairs)));
}

export function unpackPose([, hands, face]: StoredPose): SignPose {
  return {
    hands: hands.map(([x, y, size, packed]) => {
      const bytes = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0));
      const shape = Float32Array.from(new Int8Array(bytes.buffer), (v) => v / SHAPE_STEPS);
      return { shape, x, y, size };
    }),
    face: face && { x: face[0], y: face[1], size: face[2] },
  };
}

export interface Match {
  slug: string;
  distance: number;
}

/** The closest photos to a pose, nearest first, trying both hands as the lead. */
export function closestSigns(
  pose: SignPose,
  signs: { slug: string; pose: SignPose }[],
  count: number
): Match[] {
  if (!pose.hands.length) return [];
  const mirrored = mirrorPose(pose);
  return signs
    .map(({ slug, pose: other }) => ({
      slug,
      distance: Math.min(poseDistance(pose, other), poseDistance(mirrored, other) + 0.03),
    }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, count);
}
