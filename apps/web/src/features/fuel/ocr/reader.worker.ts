/**
 * Reads the digits in a photo with PaddleOCR in this worker, so the form stays responsive. The
 * engine (ONNX Runtime, WebAssembly) and the two models (about 17 MB) come from this site on first
 * use and are kept in Cache Storage, so a scan also works at a pump with no signal. Photos never
 * leave the device.
 */
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import * as ort from "onnxruntime-web/wasm";

import {
  type Box,
  decodeDigits,
  DETECTOR_NORM,
  detectorSize,
  findBoxes,
  type Look,
  RECOGNIZER_HEIGHT,
  RECOGNIZER_NORM,
  recognizerWidth,
  restyle,
  toTensor,
} from "./paddle";

// Threads need cross-origin isolation, which the app doesn't set; one is what most phones give anyway.
ort.env.wasm.numThreads = 1;

/** Versioned, so new models get a new cache and the old one is removed. */
const CACHE = "automate-ocr-ppocr-v4";
const MODELS = `${import.meta.env.BASE_URL}ocr/ppocr-v4/`;

async function download(url: string): Promise<ArrayBuffer> {
  const store = typeof caches === "undefined" ? null : await caches.open(CACHE);
  const cached = await store?.match(url);
  if (cached) return cached.arrayBuffer();
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  await store?.put(url, response.clone());
  return response.arrayBuffer();
}

let models: Promise<[ort.InferenceSession, ort.InferenceSession]> | null = null;
function load() {
  models ??= (async () => {
    const files = [wasmUrl, `${MODELS}det.onnx`, `${MODELS}rec.onnx`];
    if (typeof caches !== "undefined") {
      // Drop what older versions cached: other model folders, and an engine with another file name.
      for (const name of await caches.keys()) {
        if (name.startsWith("automate-ocr-") && name !== CACHE) await caches.delete(name);
      }
      const store = await caches.open(CACHE);
      const wanted = new Set(files.map((file) => new URL(file, self.location.href).href));
      for (const request of await store.keys()) {
        if (!wanted.has(request.url)) await store.delete(request);
      }
    }
    const [wasm, detector, recognizer] = await Promise.all(files.map(download));
    ort.env.wasm.wasmBinary = wasm;
    return Promise.all([
      ort.InferenceSession.create(new Uint8Array(detector!)),
      ort.InferenceSession.create(new Uint8Array(recognizer!)),
    ]);
  })();
  // A failed download is tried again on the next scan.
  models.catch(() => (models = null));
  return models;
}

/** The photo's area `box`, resized to `width` × `height`, in `look`. */
function pixels(photo: ImageBitmap, look: Look, box: Box, width: number, height: number) {
  const context = new OffscreenCanvas(width, height).getContext("2d", {
    willReadFrequently: true,
  })!;
  context.drawImage(photo, box.x, box.y, box.width, box.height, 0, 0, width, height);
  const image = context.getImageData(0, 0, width, height);
  restyle(image, look);
  return image;
}

async function run(
  session: ort.InferenceSession,
  data: Float32Array,
  width: number,
  height: number,
) {
  const input = new ort.Tensor("float32", data, [1, 3, height, width]);
  return (await session.run({ [session.inputNames[0]!]: input }))[session.outputNames[0]!]!;
}

/** The digits on each text line the detector finds in `look`, one line each, top to bottom. */
async function read(photo: ImageBitmap, look: Look): Promise<string> {
  const [detector, recognizer] = await load();
  const whole = { x: 0, y: 0, width: photo.width, height: photo.height };
  const map = detectorSize(photo.width, photo.height);
  const found = await run(
    detector,
    toTensor(pixels(photo, look, whole, map.width, map.height), DETECTOR_NORM),
    map.width,
    map.height,
  );
  const lines: string[] = [];
  for (const box of findBoxes(found.data as Float32Array, map, photo)) {
    const width = recognizerWidth(box);
    const scores = await run(
      recognizer,
      toTensor(pixels(photo, look, box, width, RECOGNIZER_HEIGHT), RECOGNIZER_NORM),
      width,
      RECOGNIZER_HEIGHT,
    );
    lines.push(decodeDigits(scores.data as Float32Array, scores.dims[1]!, scores.dims[2]!));
  }
  return lines.join("\n");
}

self.addEventListener(
  "message",
  (event: MessageEvent<{ id: number; photo: ImageBitmap; look: Look }>) => {
    const { id, photo, look } = event.data;
    read(photo, look)
      .then((text) => self.postMessage({ id, text }))
      .catch((error: unknown) => self.postMessage({ id, error: String(error) }))
      .finally(() => photo.close());
  },
);
