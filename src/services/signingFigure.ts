/**
 * The drawn figure that signs beside the photos on Translate.
 *
 * It copies the dictionary. Arms, hands and movement arrows were read from the
 * book's photos and hand pictures by scripts/read_dictionary_photos.py, and are
 * kept in public/data/dictionary/figures.json. Nothing is made up here except
 * how the figure rests between words.
 *
 * Places are in figure units: 0,0 is between the shoulders, which are 150 apart,
 * and y grows downward. The figure's right hand is on the left of the screen.
 */

import { GSLSearchIndexItem } from '../types/dictionary';
import { parseNumberInput, matchCloseVocabulary } from './vocabularySuggestionService';

// ─── What figures.json holds ──────────────────────────────────────────────────

/**
 * Side, palm x and y, palm length, hand shape, elbow, movement as x and y pairs
 * from the palm, hand shape at the end, and the flags below. 0 means not seen.
 */
export type StoredArm = [
  'R' | 'L',
  number,
  number,
  number,
  string,
  [number, number] | 0,
  number[] | 0,
  string | 0,
  number,
];

export interface FigureData {
  signs: [string, StoredArm[]][];
  /** Letters and numbers, from the book's hand pictures. */
  hands: Record<string, StoredArm[]>;
}

const WIGGLE = 1;
const REPEAT = 2;
/** The arrow has a head at both ends. */
const BACK_AND_FORTH = 4;
/** The arrow goes round and ends where it began. */
const CIRCLE = 8;
/** Steps per palm length in the stored shapes. */
export const SHAPE_STEPS = 40;

// ─── Poses ────────────────────────────────────────────────────────────────────

interface FigureArm {
  elbow: [number, number];
  palm: [number, number];
  /** The hand's 21 points as x, y and depth, measured from the palm. */
  points: number[];
  /** Where the hand will travel, drawn as an arrow like the one in the photo. */
  arrow?: { path: number[]; both: boolean } | null;
}

export interface FigurePose {
  right: FigureArm;
  left: FigureArm;
}

export interface SignSequence {
  word: string;
  sign: GSLSearchIndexItem | null;
  /** In milliseconds, at normal speed. */
  duration: number;
  poseAt: (ms: number) => FigurePose;
  /** Shown while paused. */
  preview: FigurePose;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const part = (ms: number, from: number, length: number) =>
  Math.min(1, Math.max(0, (ms - from) / length));

/** A loose hand hanging down, with the fingertips a little closed. */
const RESTING_HAND = [0, 1, 2, 3, 4].flatMap((finger) => {
  const x = (2 - finger) * 5;
  const reach = [17, 25, 28, 26, 21][finger];
  const joints = [0, 0.4, 0.75, 1].map((step) => [
    x * (1 - step * 0.35) + (finger === 0 ? 5 : 0),
    (finger === 0 ? -8 : 8) + reach * step,
    0,
  ]);
  return finger === 0 ? [0, -16, 0, ...joints.flat()] : joints.flat();
});

const resting = (side: 1 | -1): FigureArm => ({
  elbow: [side * 98, 104],
  palm: [side * 92, 200],
  points: RESTING_HAND.map((v, i) => (i % 3 === 0 ? v * side : v)),
});

export const RESTING_POSE: FigurePose = { right: resting(-1), left: resting(1) };

/** Hands are drawn a little large, so their shapes are easy to see. */
const HAND_SCALE = 1.15;

function unpackShape(packed: string, size: number): number[] {
  const bytes = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0));
  return Array.from(new Int8Array(bytes.buffer), (v) => (v / SHAPE_STEPS) * size * HAND_SCALE);
}

function mixArm(a: FigureArm, b: FigureArm, t: number): FigureArm {
  const lift = Math.sin(Math.PI * t) * Math.min(20, Math.hypot(b.palm[0] - a.palm[0], b.palm[1] - a.palm[1]) * 0.12);
  return {
    elbow: [mix(a.elbow[0], b.elbow[0], t), mix(a.elbow[1], b.elbow[1], t)],
    palm: [mix(a.palm[0], b.palm[0], t), mix(a.palm[1], b.palm[1], t) - lift],
    points: a.points.map((v, i) => mix(v, b.points[i], t)),
  };
}

const mixPose = (a: FigurePose, b: FigurePose, t: number): FigurePose => ({
  right: mixArm(a.right, b.right, t),
  left: mixArm(a.left, b.left, t),
});

// ─── One sign ─────────────────────────────────────────────────────────────────

const MOVE_IN = 340;
const HOLD = 320;
const MOVE_OUT = 320;

/** A point along a path of x and y pairs, with t from 0 to 1. */
export function along(path: number[], t: number): [number, number] {
  const last = path.length / 2 - 1;
  const at = Math.min(Math.max(t, 0), 1) * last;
  const i = Math.min(Math.floor(at), last - 1);
  return [
    mix(path[i * 2], path[i * 2 + 2], at - i),
    mix(path[i * 2 + 1], path[i * 2 + 3], at - i),
  ];
}

/** Bends each finger a little at its knuckle, one after the other. */
function wiggle(points: number[], ms: number): number[] {
  const out = [...points];
  for (let finger = 1; finger < 5; finger++) {
    const knuckle = finger * 4 + 1;
    const angle = Math.sin(ms / 75 + finger * 1.4) * 0.22;
    for (let joint = knuckle + 1; joint < knuckle + 4; joint++) {
      const x = points[joint * 3] - points[knuckle * 3];
      const y = points[joint * 3 + 1] - points[knuckle * 3 + 1];
      out[joint * 3] = points[knuckle * 3] + x * Math.cos(angle) - y * Math.sin(angle);
      out[joint * 3 + 1] = points[knuckle * 3 + 1] + x * Math.sin(angle) + y * Math.cos(angle);
    }
  }
  return out;
}

interface Movement {
  length: number;
  at: (ms: number) => FigureArm;
}

/** One arm's movement, from its photo and the arrow drawn on it. */
function armMovement(stored: StoredArm): Movement {
  const [side, x, y, size, shape, seenElbow, path, endShape, flags] = stored;
  const start = unpackShape(shape, size);
  const end = endShape ? unpackShape(endShape, size) : start;
  const wrist: [number, number] = [x + start[0], y + start[1]];
  const elbow: [number, number] = seenElbow || guessElbow(side, wrist);
  const both = !!(flags & BACK_AND_FORTH);
  const repeat = !!(flags & REPEAT);

  let travel = 0;
  if (path) {
    for (let i = 2; i < path.length; i += 2) {
      travel += Math.hypot(path[i] - path[i - 2], path[i + 1] - path[i - 1]);
    }
  }
  const circle = !!(flags & CIRCLE);
  const pass = Math.min(1000, Math.max(420, travel * 6));
  const moves = !!path || !!endShape;
  const length = both ? 1500 : circle ? pass * (repeat ? 2 : 1) : moves ? (repeat ? pass * 2.6 : pass) : flags ? 900 : 300;

  /** How far along the arrow the hand is. */
  const progress = (ms: number): number => {
    if (both) return 0.5 + 0.5 * Math.sin(part(ms, 0, length) * Math.PI * 4);
    if (circle) return ms >= length ? 1 : (ms / pass) % 1;
    if (!repeat) return ease(part(ms, 0, pass));
    if (ms < pass) return ease(part(ms, 0, pass));
    if (ms < pass * 1.6) return 1 - ease(part(ms, pass, pass * 0.6));
    return ease(part(ms, pass * 1.6, pass));
  };

  return {
    length,
    at: (ms) => {
      const done = progress(ms);
      const [dx, dy] = path ? along(path, done) : [0, 0];
      // "Tap twice" and the like have no arrow, so the hand makes two small taps.
      const tap =
        !moves && repeat ? Math.abs(Math.sin(part(ms, 0, length) * Math.PI * 2)) * -8 : 0;
      let points = endShape ? start.map((v, i) => mix(v, end[i], done)) : start;
      if (flags & WIGGLE && ms > 0 && ms < length) points = wiggle(points, ms);
      return {
        // The elbow follows about half of what the hand does.
        elbow: [elbow[0] + dx * 0.45, elbow[1] + (dy + tap) * 0.45],
        palm: [x + dx, y + dy + tap],
        points,
        arrow: path ? { path: path.map((v, i) => v + (i % 2 ? y : x)), both } : null,
      };
    },
  };
}

/** The elbow is out of the photo, so it goes where an arm that long would bend. */
function guessElbow(side: 'R' | 'L', [wx, wy]: [number, number]): [number, number] {
  const out = side === 'R' ? -1 : 1;
  const sx = out * SHOULDER_W;
  const reach = Math.hypot(wx - sx, wy);
  const upper = Math.max(92, reach / 2 + 4);
  const along = Math.atan2(wy, wx - sx);
  const bend = Math.acos(Math.min(1, reach / 2 / upper));
  const options = [along + bend, along - bend].map((angle): [number, number] => [
    sx + Math.cos(angle) * upper,
    Math.sin(angle) * upper,
  ]);
  // Elbows hang down and outward.
  const score = (p: [number, number]) => p[1] + p[0] * out * 0.6;
  return score(options[0]) > score(options[1]) ? options[0] : options[1];
}

interface Step {
  length: number;
  at: (ms: number) => FigurePose;
}

function photoStep(arms: StoredArm[]): Step {
  const right = arms.find((a) => a[0] === 'R');
  const left = arms.find((a) => a[0] === 'L');
  const moves = { right: right && armMovement(right), left: left && armMovement(left) };
  return {
    length: Math.max(moves.right?.length ?? 0, moves.left?.length ?? 0),
    at: (ms) => ({
      right: moves.right?.at(ms) ?? RESTING_POSE.right,
      left: moves.left?.at(ms) ?? RESTING_POSE.left,
    }),
  };
}

/** Plays steps one after the other, starting and ending with the arms at rest. */
function playSteps(steps: Step[], hold: number, between: number) {
  const starts: number[] = [];
  let clock = MOVE_IN;
  for (const step of steps) {
    starts.push(clock);
    clock += hold + step.length + hold + between;
  }
  const end = clock - between;

  const poseAt = (ms: number): FigurePose => {
    if (ms < MOVE_IN) return mixPose(RESTING_POSE, steps[0].at(0), ease(ms / MOVE_IN));
    if (ms >= end) {
      const last = steps[steps.length - 1];
      return mixPose(last.at(last.length), RESTING_POSE, ease(part(ms, end, MOVE_OUT)));
    }
    let i = starts.length - 1;
    while (starts[i] > ms) i--;
    const step = steps[i];
    const local = ms - starts[i];
    const over = hold + step.length + hold;
    if (local <= over) return step.at(Math.min(step.length, Math.max(0, local - hold)));
    return mixPose(step.at(step.length), steps[i + 1].at(0), ease((local - over) / between));
  };
  return { poseAt, duration: end + MOVE_OUT, preview: steps[0].at(0) };
}

// ─── Words ────────────────────────────────────────────────────────────────────

/** A number is signed whole when the book shows it, or digit by digit. */
function numberSteps(value: number, data: FigureData): StoredArm[][] {
  const whole = data.hands[String(value)];
  return whole ? [whole] : [...String(value)].flatMap((d) => (data.hands[d] ? [data.hands[d]] : []));
}

const spellingSteps = (word: string, data: FigureData): StoredArm[][] =>
  [...word.toUpperCase()].flatMap((c) => (data.hands[c] ? [data.hands[c]] : []));

/** Finds a word in the dictionary, or spells it, and works out how to sign it. */
export function buildSignSequence(
  word: string,
  sign: GSLSearchIndexItem | null,
  searchIndex: GSLSearchIndexItem[],
  data: FigureData
): SignSequence {
  const value = parseNumberInput(word.trim().toLowerCase());
  let found: GSLSearchIndexItem | null = null;
  let steps: StoredArm[][] = [];
  if (value !== null) {
    steps = numberSteps(value, data);
  } else {
    found = sign;
    // Short words are too easily mistaken for others, so they are spelled.
    if (!found && word.trim().length > 2) {
      const close = matchCloseVocabulary(word, searchIndex, 1);
      if (close.bestMatch && close.confidence >= 0.58) found = close.bestMatch;
    }
    const photo = found && data.signs.find(([slug]) => slug === found!.slug);
    steps = photo ? [photo[1]] : spellingSteps(found?.primaryWord ?? word, data);
  }

  if (!steps.length) {
    return { word, sign: found, duration: 1200, poseAt: () => RESTING_POSE, preview: RESTING_POSE };
  }
  const single = steps.length === 1;
  return {
    word,
    sign: found,
    ...playSteps(steps.map(photoStep), single ? HOLD : 130, single ? 0 : 150),
  };
}

// ─── Drawing ──────────────────────────────────────────────────────────────────

const SHOULDER_W = 75;
const AV = {
  SHOULDER_Y: 0,
  SHOULDER_W,
  NECK_H: 30,
  /** Half the height and width of the head. */
  HEAD_H: 65,
  HEAD_W: 46,
  // Brown skin, white shirt and black arrows, as in the photos
  BODY: '#262324',
  BODY_FILL: '#ffffff',
  SKIN: '#8b5a3c',
  HAIR: '#1d1614',
  SKIN_EDGE: '#4d2f1f',
  SKIN_SHADOW: '#5f3a25',
  FACE_LINE: '#2a1509',
};

export function drawFigure(canvas: HTMLCanvasElement, pose: FigurePose): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width, height } = canvas;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // Same studio white as the dictionary photos
  ctx.fillStyle = '#f4f5f3';
  ctx.fillRect(0, 0, width, height);

  const now = performance.now();
  const scale = Math.min(width / 420, height / 360) * 0.98;
  ctx.translate(width / 2, height * 0.48 + Math.sin(now * 0.0016) * 1.5);
  ctx.scale(scale, scale);
  drawBody(ctx, pose, now);
}

function drawBody(ctx: CanvasRenderingContext2D, pose: FigurePose, timeNow: number): void {
  // ── 1. NECK ───────────────────────────────────────────────────────────────
  const headCY = -(AV.NECK_H + AV.HEAD_H * 1.05);

  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-17, headCY + 30);
  ctx.quadraticCurveTo(-16, -14, -28, AV.SHOULDER_Y);
  ctx.lineTo(0, AV.SHOULDER_Y + 26);
  ctx.lineTo(28, AV.SHOULDER_Y);
  ctx.quadraticCurveTo(16, -14, 17, headCY + 30);
  ctx.closePath();
  ctx.fillStyle = AV.SKIN_SHADOW;
  ctx.fill();

  // ── 2. SHIRT ──────────────────────────────────────────────────────────────
  // Runs past the bottom edge, so the figure is framed like the photos.
  const S = AV.SHOULDER_W;
  ctx.beginPath();
  ctx.moveTo(-26, -7);
  ctx.quadraticCurveTo(-S * 0.7, 0, -S, 4);
  ctx.quadraticCurveTo(-S - 13, 10, -S - 8, 40);
  ctx.quadraticCurveTo(-S + 12, 110, -S + 6, 260);
  ctx.lineTo(S - 6, 260);
  ctx.quadraticCurveTo(S - 12, 110, S + 8, 40);
  ctx.quadraticCurveTo(S + 13, 10, S, 4);
  ctx.quadraticCurveTo(S * 0.7, 0, 26, -7);
  ctx.quadraticCurveTo(0, 46, -26, -7);
  ctx.closePath();
  ctx.fillStyle = AV.BODY_FILL;
  ctx.fill();
  ctx.strokeStyle = AV.BODY;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // ── 3. HEAD ───────────────────────────────────────────────────────────────
  ctx.save();
  ctx.translate(0, headCY);

  // Ears
  ctx.fillStyle = AV.SKIN_SHADOW;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(side * (AV.HEAD_W + 1), 2, 7, 13, side * 0.12, 0, Math.PI * 2);
    ctx.fill();
  }

  // Short hair, then the face over it
  ctx.beginPath();
  ctx.ellipse(0, -10, AV.HEAD_W + 3, AV.HEAD_H - 6, 0, Math.PI * 0.98, Math.PI * 2.02);
  ctx.closePath();
  ctx.fillStyle = AV.HAIR;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(-AV.HEAD_W, -18);
  ctx.bezierCurveTo(-AV.HEAD_W + 2, -58, AV.HEAD_W - 2, -58, AV.HEAD_W, -18);
  ctx.bezierCurveTo(AV.HEAD_W + 1, 26, 26, AV.HEAD_H - 4, 0, AV.HEAD_H - 4);
  ctx.bezierCurveTo(-26, AV.HEAD_H - 4, -AV.HEAD_W - 1, 26, -AV.HEAD_W, -18);
  ctx.closePath();
  ctx.fillStyle = AV.SKIN;
  ctx.fill();

  drawFace(ctx, timeNow);
  ctx.restore();

  // ── 4. ARMS ───────────────────────────────────────────────────────────────
  for (const arm of [pose.right, pose.left]) if (arm.arrow) drawArrow(ctx, arm.arrow);
  drawArm(ctx, -SHOULDER_W, pose.right);
  drawArm(ctx, SHOULDER_W, pose.left);
}

function drawFace(ctx: CanvasRenderingContext2D, timeNow: number): void {
  const HW = AV.HEAD_W;

  // ── Periodic Eye Blinking ────────────────────────────────────────────────
  // Every ~3.5s, eyes blink for ~90ms
  const isBlinking = (timeNow % 3600) < 95;

  // ── Eyebrows ─────────────────────────────────────────────────────────────
  const browY = -22;

  ctx.strokeStyle = AV.FACE_LINE;
  ctx.lineWidth   = 3.5;
  ctx.lineCap     = 'round';

  // Left brow (screen left = avatar's right)
  ctx.beginPath();
  ctx.moveTo(-HW * 0.65, browY + 4);
  ctx.quadraticCurveTo(-HW * 0.38, browY - 2, -HW * 0.12, browY + 2);
  ctx.stroke();

  // Right brow
  ctx.beginPath();
  ctx.moveTo(HW * 0.12, browY + 2);
  ctx.quadraticCurveTo(HW * 0.38, browY - 2, HW * 0.65, browY + 4);
  ctx.stroke();

  // ── Eyes ──────────────────────────────────────────────────────────────────
  const eyeH = isBlinking ? 1.0 : 3.5;

  // Left eye
  ctx.beginPath();
  ctx.ellipse(-HW * 0.38, -8, 9, eyeH, 0, 0, Math.PI * 2);
  ctx.strokeStyle = AV.FACE_LINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = 'white';
  ctx.fill();

  if (!isBlinking) {
    ctx.beginPath();
    ctx.ellipse(-HW * 0.38, -8, 4.5, Math.max(1, eyeH * 0.75), 0, 0, Math.PI * 2);
    ctx.fillStyle = '#1a1a3e';
    ctx.fill();

    // Specular catchlight
    ctx.beginPath();
    ctx.ellipse(-HW * 0.36, -10, 1.5, 1.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'white';
    ctx.fill();
  }

  // Right eye
  ctx.beginPath();
  ctx.ellipse(HW * 0.38, -8, 9, eyeH, 0, 0, Math.PI * 2);
  ctx.strokeStyle = AV.FACE_LINE;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = 'white';
  ctx.fill();

  if (!isBlinking) {
    ctx.beginPath();
    ctx.ellipse(HW * 0.38, -8, 4.5, Math.max(1, eyeH * 0.75), 0, 0, Math.PI * 2);
    ctx.fillStyle = '#1a1a3e';
    ctx.fill();

    // Specular catchlight
    ctx.beginPath();
    ctx.ellipse(HW * 0.40, -10, 1.5, 1.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'white';
    ctx.fill();
  }

  // ── Nose ──────────────────────────────────────────────────────────────────
  ctx.beginPath();
  ctx.moveTo(-4, 2);
  ctx.quadraticCurveTo(-8, 16, 0, 20);
  ctx.quadraticCurveTo(8, 16, 4, 2);
  ctx.strokeStyle = AV.FACE_LINE;
  ctx.lineWidth   = 1.8;
  ctx.stroke();

  // ── Mouth ─────────────────────────────────────────────────────────────────
  const mY = 30;
  ctx.beginPath();
  ctx.moveTo(-16, mY);
  ctx.quadraticCurveTo(0, mY + 2, 16, mY);
  ctx.strokeStyle = AV.FACE_LINE;
  ctx.lineWidth = 2.5;
  ctx.stroke();
}

/** A limb that narrows from one end to the other. */
function taper(
  ctx: CanvasRenderingContext2D,
  x1: number, y1: number, r1: number,
  x2: number, y2: number, r2: number,
  color: string,
  end: 'round' | 'butt' = 'round',
  inset = 0
): void {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const nx = -Math.sin(a);
  const ny = Math.cos(a);
  const ex = x2 - Math.cos(a) * inset;
  const ey = y2 - Math.sin(a) * inset;
  ctx.beginPath();
  ctx.arc(x1, y1, r1, a + Math.PI / 2, a - Math.PI / 2);
  ctx.lineTo(ex - nx * r2, ey - ny * r2);
  if (end === 'round') ctx.arc(ex, ey, r2, a - Math.PI / 2, a + Math.PI / 2);
  else ctx.lineTo(ex + nx * r2, ey + ny * r2);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function drawArm(ctx: CanvasRenderingContext2D, sx: number, arm: FigureArm): void {
  const sy = AV.SHOULDER_Y + 12;
  const [ex, ey] = arm.elbow;
  const wx = arm.palm[0] + arm.points[0];
  const wy = arm.palm[1] + arm.points[1];

  // The bare arm, drawn once as an edge and once as skin
  for (const [color, extra] of [[AV.SKIN_EDGE, 3], [AV.SKIN, 0]] as const) {
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.lineWidth = 19 + extra;
    ctx.stroke();
    taper(ctx, ex, ey, 9.5 + extra / 2, wx, wy, 7.5 + extra / 2, color);
  }

  // Short sleeve
  const cuffX = sx + (ex - sx) * 0.52;
  const cuffY = sy + (ey - sy) * 0.52;
  taper(ctx, sx, sy, 15.5, cuffX, cuffY, 15.5, AV.BODY, 'butt');
  taper(ctx, sx, sy, 13, cuffX, cuffY, 13, AV.BODY_FILL, 'butt', 2.5);

  drawHand(ctx, arm);
}

const PALM = [0, 1, 5, 9, 13, 17];

function drawHand(ctx: CanvasRenderingContext2D, { palm, points }: FigureArm): void {
  const at = (i: number): [number, number] => [palm[0] + points[i * 3], palm[1] + points[i * 3 + 1]];
  const line = (joints: number[], width: number, closed = false) => {
    for (const [color, w] of [[AV.SKIN_EDGE, width + 2.4], [AV.SKIN, width]] as const) {
      ctx.beginPath();
      joints.forEach((i) => ctx.lineTo(...at(i)));
      if (closed) ctx.closePath();
      ctx.strokeStyle = ctx.fillStyle = color;
      ctx.lineWidth = w;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (closed) ctx.fill();
      ctx.stroke();
    }
  };
  const depth = (joints: number[]) =>
    joints.reduce((sum, i) => sum + points[i * 3 + 2], 0) / joints.length;

  // Furthest first, so fingers folded over the palm are drawn on top of it.
  const parts = [
    { joints: PALM, width: 7, closed: true, depth: depth(PALM) },
    ...[1, 5, 9, 13, 17].map((first) => ({
      joints: [first, first + 1, first + 2, first + 3],
      width: first === 1 ? 8 : 7,
      closed: false,
      depth: depth([first + 1, first + 2, first + 3]),
    })),
  ].sort((a, b) => b.depth - a.depth);
  for (const p of parts) line(p.joints, p.width, p.closed);
}

function drawArrow(
  ctx: CanvasRenderingContext2D,
  { path, both }: { path: number[]; both: boolean }
): void {
  const n = path.length;
  ctx.strokeStyle = ctx.fillStyle = AV.BODY;
  ctx.lineWidth = 3;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i < n; i += 2) ctx.lineTo(path[i], path[i + 1]);
  ctx.stroke();
  arrowHead(ctx, path[n - 4], path[n - 3], path[n - 2], path[n - 1], 13);
  if (both) arrowHead(ctx, path[2], path[3], path[0], path[1], 13);
}

function arrowHead(
  ctx: CanvasRenderingContext2D,
  fx: number, fy: number,
  tx: number, ty: number,
  sz: number
): void {
  const a = Math.atan2(ty - fy, tx - fx);
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(tx - sz * Math.cos(a - Math.PI / 6), ty - sz * Math.sin(a - Math.PI / 6));
  ctx.lineTo(tx - sz * Math.cos(a + Math.PI / 6), ty - sz * Math.sin(a + Math.PI / 6));
  ctx.closePath();
  ctx.fill();
}

/** Reads a word aloud. */
export function speakWord(word: string, lang = 'en-US'): void {
  if (!window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(word);
  u.lang  = lang;
  u.rate  = 0.85;
  u.pitch = 1;
  window.speechSynthesis.speak(u);
}

