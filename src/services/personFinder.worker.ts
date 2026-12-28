/**
 * Finds people in a picture and their shoulders, arms and face with YOLO11n-pose
 * from Ultralytics, away from the page so
 * it never makes the camera stutter. The model's licence is AGPL-3.0.
 */

import * as ort from 'onnxruntime-web/wasm';

export interface PersonBox {
  /** Corners as fractions of the picture. */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  score: number;
  /** 17 body points as x, y and score, starting with the nose, eyes, ears and shoulders. */
  body: [number, number, number][];
}

const SIZE = 416;
const MIN_SCORE = 0.4;
const BODY_POINTS = 17;

let session: Promise<ort.InferenceSession> | null = null;
const canvas = new OffscreenCanvas(SIZE, SIZE);
const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

function load(wasm: ArrayBuffer, model: ArrayBuffer, loader: string) {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = wasm;
  ort.env.wasm.wasmPaths = { mjs: loader };
  return ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'] });
}

async function findPeople(yolo: ort.InferenceSession, picture: ImageBitmap): Promise<PersonBox[]> {
  const scale = Math.min(SIZE / picture.width, SIZE / picture.height);
  ctx.fillStyle = 'rgb(114, 114, 114)';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.drawImage(picture, 0, 0, picture.width * scale, picture.height * scale);
  const { data } = ctx.getImageData(0, 0, SIZE, SIZE);
  // The model reads red, green, blue planes with values from 0 to 1.
  const area = SIZE * SIZE;
  const input = new Float32Array(area * 3);
  for (let i = 0; i < area; i++) {
    input[i] = data[i * 4] / 255;
    input[area + i] = data[i * 4 + 1] / 255;
    input[area * 2 + i] = data[i * 4 + 2] / 255;
  }
  const result = await yolo.run({
    [yolo.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]),
  });
  const output = result[yolo.outputNames[0]];
  const out = output.data as Float32Array;

  // One column per candidate. The rows are centre x and y, width, height, how sure
  // it is of a person, then x, y and score for each body point.
  const count = output.dims[2];
  const width = picture.width * scale;
  const height = picture.height * scale;
  const people: PersonBox[] = [];
  for (let i = 0; i < count; i++) {
    const score = out[count * 4 + i];
    if (score < MIN_SCORE) continue;
    const cx = out[i] / width;
    const cy = out[count + i] / height;
    const w = out[count * 2 + i] / width;
    const h = out[count * 3 + i] / height;
    people.push({
      x1: Math.max(0, cx - w / 2),
      y1: Math.max(0, cy - h / 2),
      x2: Math.min(1, cx + w / 2),
      y2: Math.min(1, cy + h / 2),
      score,
      body: Array.from({ length: BODY_POINTS }, (_, p): [number, number, number] => [
        out[count * (5 + p * 3) + i] / width,
        out[count * (6 + p * 3) + i] / height,
        out[count * (7 + p * 3) + i],
      ]),
    });
  }
  return people;
}

self.onmessage = async ({ data }) => {
  try {
    if (data.load) {
      session = load(data.load.wasm, data.load.model, data.load.loader);
      await session;
      self.postMessage({ ready: true });
      return;
    }
    if (!session) return;
    const people = await findPeople(await session, data.picture);
    data.picture.close();
    self.postMessage({ people });
  } catch (err) {
    self.postMessage({ error: String(err) });
  }
};
