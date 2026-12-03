/**
 * PaddleOCR (PP-OCRv4 mobile, ONNX) without the browser, so it can be tested: the input tensors,
 * the text boxes in the detector's map, and the digits in the recognizer's output.
 */

/** RGBA pixels, as in ImageData. */
export type Pixels = { data: Uint8ClampedArray; width: number; height: number };
export type Box = { x: number; y: number; width: number; height: number };
type Size = { width: number; height: number };

export const DETECTOR_NORM = { mean: [0.485, 0.456, 0.406], std: [0.229, 0.224, 0.225] } as const;
export const RECOGNIZER_NORM = { mean: [0.5, 0.5, 0.5], std: [0.5, 0.5, 0.5] } as const;
export const RECOGNIZER_HEIGHT = 48;

/**
 * Renderings to read a photo in, as taken first. A backlit display the detector misses as taken
 * often shows up in negative, or in its blue channel alone.
 */
export const LOOKS = ["photo", "negative", "blue", "grey negative"] as const;
export type Look = (typeof LOOKS)[number];

/** One way to read a photo: a look, the photo turned some degrees clockwise, its levels stretched. */
export type Attempt = { look: Look; turn: number; stretch: boolean };

const attempt = (look: Look, turn = 0, stretch = false): Attempt => ({ look, turn, stretch });

/**
 * The ways to read a photo, in order, until the numbers fit: as taken, then other looks, stretched
 * levels for a dark photo, and turned 12° each way for a tilted one (any re-rendering also gives
 * the models a fresh chance at glare and blur). Ordered by how many hard test photos each one read
 * (a harsh set made from real pump and odometer photos) for the fewest reads.
 */
export const ATTEMPTS: Attempt[] = [
  attempt("photo"),
  attempt("negative"),
  attempt("blue", 0, true),
  attempt("negative", 12),
  attempt("negative", -12),
  attempt("blue"),
  attempt("blue", 12),
  attempt("blue", -12),
  attempt("grey negative", 0, true),
];

/** Stretches `pixels`' levels in place: the darkest and brightest 1% become black and white. */
export function stretch({ data }: Pixels) {
  const counts = new Uint32Array(256);
  for (let i = 0; i < data.length; i += 4) {
    counts[Math.round(0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!)]!++;
  }
  const cut = data.length / 4 / 100;
  let [low, high, seen] = [0, 255, 0];
  while (low < 255 && (seen += counts[low]!) <= cut) low++;
  seen = 0;
  while (high > 0 && (seen += counts[high]!) <= cut) high--;
  // A flat area (a plain crop) has nothing to stretch.
  if (high - low < 8) return;
  const scale = 255 / (high - low);
  for (let i = 0; i < data.length; i++) if (i % 4 !== 3) data[i] = (data[i]! - low) * scale;
}

/** Turns `pixels` into `look`, in place. */
export function restyle({ data }: Pixels, look: Look) {
  if (look === "photo") return;
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
    const grey = look === "blue" ? b : 255 - (0.299 * r + 0.587 * g + 0.114 * b);
    data[i] = look === "negative" ? 255 - r : grey;
    data[i + 1] = look === "negative" ? 255 - g : grey;
    data[i + 2] = look === "negative" ? 255 - b : grey;
  }
}

/** The detector's input: up to 960 px, small photos enlarged to 640 px, in multiples of 32. */
export function detectorSize(width: number, height: number): Size {
  let scale = Math.min(1, 960 / Math.max(width, height));
  if (Math.min(width, height) * scale < 640) {
    scale = Math.min(640 / Math.min(width, height), 1280 / Math.max(width, height));
  }
  const round = (value: number) => Math.max(32, Math.round((value * scale) / 32) * 32);
  return { width: round(width), height: round(height) };
}

/** A text line's width at the recognizer's height, keeping its shape. */
export const recognizerWidth = (box: Box) =>
  Math.max(16, Math.min(1600, Math.round((RECOGNIZER_HEIGHT * box.width) / box.height)));

/** RGBA → the float tensor the models take: channels first, BGR, (value / 255 − mean) / std. */
export function toTensor(
  { data, width, height }: Pixels,
  { mean, std }: { mean: readonly number[]; std: readonly number[] },
): Float32Array {
  const size = width * height;
  const out = new Float32Array(3 * size);
  for (let i = 0; i < size; i++) {
    for (let c = 0; c < 3; c++)
      out[c * size + i] = (data[i * 4 + 2 - c]! / 255 - mean[c]!) / std[c]!;
  }
  return out;
}

/**
 * Text boxes in the detector's probability map (DB post-processing): pixels above 0.3 joined into
 * areas, kept when their mean is at least 0.6, grown back to the text's full size (the detector
 * shrinks text by an "unclip" ratio of 1.5) and scaled to the photo. Top to bottom, left to right.
 */
export function findBoxes(prob: Float32Array, map: Size, photo: Size): Box[] {
  const { width: W, height: H } = map;
  const seen = new Uint8Array(W * H);
  const boxes: Box[] = [];
  const sx = photo.width / W;
  const sy = photo.height / H;
  for (let start = 0; start < W * H; start++) {
    if (seen[start] || prob[start]! <= 0.3) continue;
    let [x0, y0, x1, y1, count, sum] = [W, H, 0, 0, 0, 0];
    const stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % W;
      const y = (p - x) / W;
      count++;
      sum += prob[p]!;
      [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
      for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) {
        if (q >= 0 && q < W * H && !seen[q] && prob[q]! > 0.3) {
          seen[q] = 1;
          stack.push(q);
        }
      }
    }
    const [w, h] = [x1 - x0 + 1, y1 - y0 + 1];
    if (count < 12 || sum / count < 0.6 || Math.min(w, h) < 3) continue;
    const grow = (w * h * 1.5) / (2 * (w + h));
    const left = Math.max(0, Math.floor((x0 - grow) * sx));
    const top = Math.max(0, Math.floor((y0 - grow) * sy));
    const right = Math.min(photo.width, Math.ceil((x1 + 1 + grow) * sx));
    const bottom = Math.min(photo.height, Math.ceil((y1 + 1 + grow) * sy));
    boxes.push({ x: left, y: top, width: right - left, height: bottom - top });
  }
  return boxes.sort((a, b) => a.y - b.y || a.x - b.x);
}

/**
 * The recognizer's classes for digits, the point and the space: their lines in PaddleOCR's
 * `ppocr_keys_v1.txt` (the PP-OCRv4 model's dictionary), plus one for the blank at 0.
 */
const DIGIT_CLASSES = new Map<number, string>([
  [26, "0"],
  [93, "1"],
  [25, "2"],
  [94, "3"],
  [632, "4"],
  [631, "5"],
  [933, "6"],
  [29, "7"],
  [27, "8"],
  [1109, "9"],
  [466, "."],
  [6624, " "],
]);

/**
 * The digits in the recognizer's output ([steps × classes] scores): each step's best class among
 * blank and the digits (an unclear digit is read as the likeliest digit, never a letter), repeats
 * merged and blanks dropped (greedy CTC).
 */
export function decodeDigits(scores: Float32Array, steps: number, classes: number): string {
  let text = "";
  let previous = -1;
  for (let step = 0; step < steps; step++) {
    const row = step * classes;
    let best = 0;
    for (const index of DIGIT_CLASSES.keys()) {
      if (scores[row + index]! > scores[row + best]!) best = index;
    }
    if (best !== previous && best !== 0) text += DIGIT_CLASSES.get(best);
    previous = best;
  }
  return text.trim();
}
