/**
 * Compares the hands in a camera frame with the hands in the dictionary photos.
 *
 * It uses the same readings as the signing figure (figures.json): the shape of
 * each hand, where it is beside the body, and the path its arrow shows. Camera
 * frames are measured the same way, and the signs with the most similar hands and
 * movement win.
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
  /** Places along the arrow, or just one when no arrow was found. */
  places: [number, number][];
}

export interface SignPhoto {
  slug: string;
  hands: SignHand[];
  /** The description says it moves, but its photo shows no path to compare. */
  pathUnknown: boolean;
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
const BETWEEN_HANDS = 0.07;
const BESIDE_BODY = 0.06;
const NO_BODY = 0.06;
/** How far, in radians, a hand may be turned from the photo, and what each costs. */
const MOST_TURN = 0.45;
const TURN_COST = 0.1;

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

/** What `shapeDistance` needs to find the best turn of a hand. The same for every sign. */
type TurnMatrix = [number, number, number, number, number, number];
const turnMatrices = new WeakMap<Float32Array, TurnMatrix>();

/** The inverse of the hand's inertia, as xx, yy, zz, xy, xz and yz. */
function turnMatrix(hand: Float32Array): TurnMatrix {
  const known = turnMatrices.get(hand);
  if (known) return known;
  let [a, b, c, d, e, f] = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 21; i++) {
    const w = POINT_WEIGHTS[i];
    const [x, y, z] = [hand[i * 3], hand[i * 3 + 1], hand[i * 3 + 2]];
    a += w * (y * y + z * z);
    b += w * (x * x + z * z);
    c += w * (x * x + y * y);
    d -= w * x * y;
    e -= w * x * z;
    f -= w * y * z;
  }
  const size = a * (b * c - f * f) - d * (d * c - f * e) + e * (d * f - b * e) || 1;
  const matrix: TurnMatrix = [
    (b * c - f * f) / size,
    (a * c - e * e) / size,
    (a * b - d * d) / size,
    (e * f - d * c) / size,
    (d * f - e * b) / size,
    (d * e - a * f) / size,
  ];
  turnMatrices.set(hand, matrix);
  return matrix;
}

/**
 * How different two hand shapes are. Nobody holds a hand at exactly the angle in
 * the photo, so `hand` is first turned a little towards `photo`.
 */
function shapeDistance(hand: Float32Array, photo: Float32Array): number {
  let [tx, ty, tz] = [0, 0, 0];
  for (let k = 0; k < 63; k += 3) {
    const w = POINT_WEIGHTS[k / 3];
    tx += w * (hand[k + 1] * photo[k + 2] - hand[k + 2] * photo[k + 1]);
    ty += w * (hand[k + 2] * photo[k] - hand[k] * photo[k + 2]);
    tz += w * (hand[k] * photo[k + 1] - hand[k + 1] * photo[k]);
  }
  const [xx, yy, zz, xy, xz, yz] = turnMatrix(hand);
  let x = xx * tx + xy * ty + xz * tz;
  let y = xy * tx + yy * ty + yz * tz;
  let z = xz * tx + yz * ty + zz * tz;
  const turn = Math.sqrt(x * x + y * y + z * z);
  const keep = turn > MOST_TURN ? MOST_TURN / turn : 1;
  x *= keep;
  y *= keep;
  z *= keep;

  let sum = 0;
  for (let k = 0; k < 63; k += 3) {
    const [hx, hy, hz] = [hand[k], hand[k + 1], hand[k + 2]];
    const dx = hx + y * hz - z * hy - photo[k];
    const dy = hy + z * hx - x * hz - photo[k + 1];
    const dz = (hz + x * hy - y * hx - photo[k + 2]) * DEPTH_WEIGHT;
    sum += POINT_WEIGHTS[k / 3] * Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
  return sum / WEIGHT_SUM + TURN_COST * turn * keep;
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
        ? (BESIDE_BODY * place((hand.x - x) / PALM_UNITS, (hand.y - y) / PALM_UNITS, 4)) /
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
    options.push(
      [
        [0, 0],
        [1, 1],
      ],
      [
        [0, 1],
        [1, 0],
      ]
    );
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
const WIGGLE_OR_REPEAT = 1 | 2;

export const unpackSign = ([slug, arms]: [string, StoredArm[]]): SignPhoto => ({
  slug,
  pathUnknown: arms.every((arm) => !arm[6]) && arms.some((arm) => arm[8] & WIGGLE_OR_REPEAT),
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

const MIRROR_COST = 0.03;

/** How far one frame is from every sign, with either hand as the lead. */
export function compareWithAll(pose: SignPose, signs: SignPhoto[]): Float32Array {
  const mirrored = mirrorPose(pose);
  return Float32Array.from(signs, ({ hands }) =>
    Math.min(poseDistance(pose, hands), poseDistance(mirrored, hands) + MIRROR_COST)
  );
}

const nearestFirst = (signs: SignPhoto[], distances: ArrayLike<number>, count: number): Match[] =>
  signs
    .map(({ slug }, i) => ({ slug, distance: distances[i] }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, count);

/** The closest signs to a pose, nearest first. */
export const closestSigns = (pose: SignPose, signs: SignPhoto[], count: number): Match[] =>
  pose.hands.length ? nearestFirst(signs, compareWithAll(pose, signs), count) : [];

/** How far a hand moves, in palm lengths, or changes shape before it counts as a new pose. */
const NEW_PLACE = 0.7;
const NEW_SHAPE = 0.35;

/** Whether the hands moved or changed shape between two frames. A hand that hid did not. */
export function hasChanged(before: SignPose, now: SignPose): boolean {
  const [few, many] =
    before.hands.length <= now.hands.length ? [before.hands, now.hands] : [now.hands, before.hands];
  // Places cannot be compared if the body was only seen in one of them.
  const comparable = before.placed === now.placed;
  return few.some((hand) => {
    const gap = (other: HandPose) => Math.hypot(other.x - hand.x, other.y - hand.y) / hand.size;
    const same = many.reduce((a, b) => (gap(b) < gap(a) ? b : a));
    return (
      (comparable && gap(same) > NEW_PLACE) || shapeDistance(hand.shape, same.shape) > NEW_SHAPE
    );
  });
}

// ── Movement ─────────────────────────────────────────────────────────────────

/** One camera frame of a sign being made. */
export interface Reading {
  at: number;
  pose: SignPose;
  /** From `compareWithAll`. */
  distances: Float32Array;
}

type Path = [number, number][];

/** Share of the frames that count. The rest are the hands on their way up or down. */
const FRAMES_USED = 0.5;
const SHORTLIST = 60;
const MOVEMENT = 0.12;
const PATH_UNKNOWN = 0.5;
const [SHORTEST_MOVE, LONGEST_MOVE] = [250, 1700];
/** Hands shake a little, so movement below this many units says nothing. */
const STEADY = 14;

const spread = (path: Path): number => {
  const xs = path.map(([x]) => x);
  const ys = path.map(([, y]) => y);
  return Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
};

const centred = (path: Path): Path => {
  const x = path.reduce((sum, p) => sum + p[0], 0) / path.length;
  const y = path.reduce((sum, p) => sum + p[1], 0) / path.length;
  return path.map((p) => [p[0] - x, p[1] - y]);
};

interface Track {
  at: number;
  point: [number, number];
}

/** Where the leftmost and rightmost hand went. One entry if only one hand was in view. */
function handTracks(readings: Reading[]): Track[][] {
  const both = readings.filter((r) => r.pose.hands.length === 2);
  const two = both.length > readings.length / 2;
  const track = (side: 0 | 1): Track[] =>
    (two ? both : readings).map(({ at, pose }) => {
      const byX = [...pose.hands].sort((a, b) => a.x - b.x);
      const hand = byX[Math.min(side, byX.length - 1)];
      // Without a body to measure by, the hand's own size gives the scale.
      const scale = pose.placed ? 1 : PALM_UNITS / hand.size;
      return { at, point: [hand.x * scale, hand.y * scale] };
    });
  return two ? [track(0), track(1)] : [track(0)];
}

/** Every stretch of a track that could be one movement, as evenly timed points. */
function stretches(track: Track[]): Path[] {
  const out: Path[] = [];
  for (let from = 0; from < track.length; from++) {
    for (let to = from + 2; to < track.length; to++) {
      const time = track[to].at - track[from].at;
      if (time < SHORTEST_MOVE) continue;
      if (time > LONGEST_MOVE) break;
      let i = from;
      const path = Array.from({ length: MOMENTS }, (_, m): [number, number] => {
        const at = track[from].at + (time * m) / (MOMENTS - 1);
        while (i < to - 1 && track[i + 1].at < at) i++;
        const [a, b] = [track[i], track[i + 1]];
        const t = Math.min(1, (at - a.at) / (b.at - a.at || 1));
        return [
          a.point[0] + (b.point[0] - a.point[0]) * t,
          a.point[1] + (b.point[1] - a.point[1]) * t,
        ];
      });
      if (spread(path) > STEADY) out.push(centred(path));
    }
  }
  return out;
}

/** How unlike a sign's path the closest stretch is: 0 is the same, 1 is unrelated. */
function pathDistance(made: Path[], path: Path): number {
  const drawn = centred(path);
  const size = drawn.reduce((sum, [x, y]) => sum + x * x + y * y, 0) || 1;
  let best = 1;
  for (const stretch of made) {
    // People move further or less far than the arrow, so only its form counts.
    const dot = stretch.reduce((sum, [x, y], m) => sum + x * drawn[m][0] + y * drawn[m][1], 0);
    const scale = Math.min(2, Math.max(0.5, dot / size));
    const gap = stretch.reduce(
      (sum, [x, y], m) => sum + (x - drawn[m][0] * scale) ** 2 + (y - drawn[m][1] * scale) ** 2,
      0
    );
    best = Math.min(best, Math.sqrt(gap / (size * scale * scale)));
  }
  return best;
}

/** How unlike a sign's movement the hands' movement was, from 0 to 1. */
function movementDistance(made: Path[][], stillness: number, sign: SignPhoto): number {
  if (sign.pathUnknown) return PATH_UNKNOWN;
  const flip = (path: Path): Path => path.map(([x, y]) => [-x, y]);
  const moving = sign.hands
    .filter((hand) => hand.places.length > 1)
    .sort((a, b) => a.places[0][0] - b.places[0][0])
    .map((hand) => hand.places);
  if (!moving.length || moving.every((path) => spread(path) < STEADY)) return 1 - stillness;
  const compare = (paths: Path[]) => {
    if (paths.length === 2 && made.length === 2) {
      return (pathDistance(made[0], paths[0]) + pathDistance(made[1], paths[1])) / 2;
    }
    return Math.min(...made.flatMap((m) => paths.map((path) => pathDistance(m, path))));
  };
  return Math.min(compare(moving), compare([...moving].reverse().map(flip)));
}

/**
 * The closest signs to a whole sign made on camera, nearest first. Hand shapes
 * decide most of it, and movement separates signs whose hands look alike.
 */
export function closestToReadings(readings: Reading[], signs: SignPhoto[], count: number): Match[] {
  if (!readings.length) return [];
  const used = Math.max(1, Math.ceil(readings.length * FRAMES_USED));
  const shapes = signs.map((_, i) => {
    const sorted = readings.map((r) => r.distances[i]).sort((a, b) => a - b);
    return sorted.slice(0, used).reduce((sum, d) => sum + d, 0) / used;
  });
  const bySlug = new Map(signs.map((sign) => [sign.slug, sign]));
  const shortlist = nearestFirst(signs, shapes, SHORTLIST).map((m) => ({
    sign: bySlug.get(m.slug)!,
    distance: m.distance,
  }));

  const tracks = handTracks(readings);
  const made = tracks.map(stretches);
  // The way up and down does not count against a sign that stays still.
  const middle = tracks.map((t) =>
    spread(t.slice(Math.floor(t.length / 4), Math.ceil(t.length * 0.9)).map((p) => p.point))
  );
  const stillness = 1 - Math.min(1, Math.max(0, Math.max(...middle) - STEADY) / 60);
  return shortlist
    .map(({ sign, distance }) => ({
      slug: sign.slug,
      distance: distance + MOVEMENT * movementDistance(made, stillness, sign),
    }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, count);
}
