/**
 * Finds people in a picture with YOLOX-Nano, away from the page so it never
 * makes the camera stutter. YOLOX is the YOLO model with a licence (Apache 2.0)
 * that fits this MIT project.
 */

import * as ort from 'onnxruntime-web/wasm';

export interface PersonBox {
  /** Corners as fractions of the picture. */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  score: number;
}

const SIZE = 416;
const MIN_SCORE = 0.4;
/** Each output row is centre, size, "is an object", then 80 classes. Person is the first. */
const ROW = 85;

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
  // The model reads blue, green, red planes with values from 0 to 255.
  const area = SIZE * SIZE;
  const input = new Float32Array(area * 3);
  for (let i = 0; i < area; i++) {
    input[i] = data[i * 4 + 2];
    input[area + i] = data[i * 4 + 1];
    input[area * 2 + i] = data[i * 4];
  }
  const result = await yolo.run({
    [yolo.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]),
  });
  const out = result[yolo.outputNames[0]].data as Float32Array;

  const people: PersonBox[] = [];
  let row = 0;
  for (const stride of [8, 16, 32]) {
    const cells = SIZE / stride;
    for (let gy = 0; gy < cells; gy++) {
      for (let gx = 0; gx < cells; gx++, row += ROW) {
        const score = out[row + 4] * out[row + 5];
        if (score < MIN_SCORE) continue;
        const cx = ((out[row] + gx) * stride) / scale / picture.width;
        const cy = ((out[row + 1] + gy) * stride) / scale / picture.height;
        const w = (Math.exp(out[row + 2]) * stride) / scale / picture.width;
        const h = (Math.exp(out[row + 3]) * stride) / scale / picture.height;
        people.push({
          x1: Math.max(0, cx - w / 2),
          y1: Math.max(0, cy - h / 2),
          x2: Math.min(1, cx + w / 2),
          y2: Math.min(1, cy + h / 2),
          score,
        });
      }
    }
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
