/** Reading a fill-up from photos of the pump display and the odometer, on this device. */

import { type Attempt, ATTEMPTS } from "./ocr/paddle";

export type PumpReading = { totalAmount: string; quantity: string; pricePerUnit: string };

let reader: Worker | null = null;
let nextId = 0;

/**
 * The digits in a photo, one text line per line, read in `attempt` by PaddleOCR in a worker
 * (`ocr/reader.worker.ts`). The models load on first use and stay for the session; the photo
 * itself never leaves the device. The worker gets a copy, so `photo` can be read again.
 */
function readDigits(photo: ImageBitmap, attempt: Attempt): Promise<string> {
  const worker = (reader ??= new Worker(new URL("./ocr/reader.worker.ts", import.meta.url), {
    type: "module",
  }));
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const done = () => {
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
    };
    const onMessage = ({ data }: MessageEvent<{ id: number; text?: string; error?: string }>) => {
      if (data.id !== id) return;
      done();
      if (data.text === undefined) reject(new Error(data.error));
      else resolve(data.text);
    };
    // The worker itself failed (its script didn't load): start a new one next time.
    const onError = () => {
      done();
      reader = null;
      reject(new Error("The reader couldn't start."));
    };
    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", onError);
    worker.postMessage({ id, photo, attempt });
  });
}

/** Plenty for the reader (it finds text at up to 960 px and reads lines at 48 px high). */
const MAX_SIDE = 2048;
/** No new attempt after this long: a photo that hasn't read by then rarely does. */
const TIME_LIMIT_MS = 15_000;

/** The photo decoded once, a phone camera's 12 MP brought down to `MAX_SIDE`. */
async function decode(photo: HTMLCanvasElement | File): Promise<ImageBitmap> {
  const bitmap = await createImageBitmap(photo);
  const scale = MAX_SIDE / Math.max(bitmap.width, bitmap.height);
  if (scale >= 1) return bitmap;
  const smaller = await createImageBitmap(bitmap, {
    resizeWidth: Math.round(bitmap.width * scale),
    resizeHeight: Math.round(bitmap.height * scale),
    resizeQuality: "high",
  });
  bitmap.close();
  return smaller;
}

/**
 * What `parse` finds in a photo: read in each of `ATTEMPTS` in turn (other looks, the photo turned
 * a little) until `parse` finds its numbers in everything read so far. A clear photo takes one
 * read; a hard one more, up to `TIME_LIMIT_MS`.
 */
export async function scanPhoto<T>(
  photo: HTMLCanvasElement | File,
  parse: (text: string) => T | null,
): Promise<T | null> {
  const bitmap = await decode(photo);
  const started = Date.now();
  try {
    let text = "";
    for (const attempt of ATTEMPTS) {
      if (Date.now() - started > TIME_LIMIT_MS) break;
      text += `\n${await readDigits(bitmap, attempt)}`;
      const found = parse(text);
      if (found) return found;
    }
    return null;
  } finally {
    bitmap.close();
  }
}

const NUMBER = /\d+(?:\.\d+)?/g;

/**
 * Numbers in OCR text, as read ("3380.00", "045231"), plus each line with its gaps closed: a
 * segmented "1" sits apart from its neighbours, so "8 1.03" is also tried as "81.03".
 */
const numbersIn = (text: string) => [
  ...(text.match(NUMBER) ?? []),
  ...text
    .split("\n")
    .filter((line) => /\d\s+\d/.test(line))
    .flatMap((line) => line.replace(/\s+/g, "").match(NUMBER) ?? []),
];

/**
 * Every run of neighbouring pieces on each line, joined: besides a gap inside a number, a stray
 * segment can sit next to it ("29 8 103" hides "81.03"). The pump's check sorts out the extra runs.
 */
const runsIn = (text: string) =>
  text.split("\n").flatMap((line) => {
    const pieces = line.trim().split(/\s+/);
    return pieces.flatMap((_, start) =>
      pieces.slice(start).flatMap(
        (__, length) =>
          pieces
            .slice(start, start + length + 1)
            .join("")
            .match(NUMBER) ?? [],
      ),
    );
  });

/**
 * A token as a pump figure: a pump shows two or three decimals, so a token with fewer is a misread,
 * and one without a point lost it (it goes back before the last two digits). Null for "8" or "9.8".
 */
const asFigure = (token: string) =>
  token.includes(".")
    ? /\.\d{2,3}$/.test(token)
      ? token
      : null
    : token.length >= 3
      ? `${token.slice(0, -2)}.${token.slice(-2)}`
      : null;

/** What a unit of fuel can cost at an Indian pump, in rupees: wide, so price changes stay inside. */
const RATES: Record<string, [number, number]> = { L: [40, 250], kg: [30, 200], kWh: [5, 60] };

/**
 * Amount, volume and rate: the three figures on the display where volume × rate ≈ amount, which
 * also tells which is which. Three different figures: the same digits read twice ("123", "1.23")
 * count once. Null when no three fit.
 */
export function readPump(text: string, unit: string): PumpReading | null {
  const [minRate, maxRate] = RATES[unit] ?? [5, 300];
  const byDigits = new Map<string, string>();
  for (const token of runsIn(text)) {
    const figure = asFigure(token);
    const digits = token.replace(".", "");
    // A point the reader saw beats one put back.
    if (figure && (!byDigits.has(digits) || token.includes("."))) byDigits.set(digits, figure);
  }
  const figures = [...byDigits.values()];
  let best: { reading: PumpReading; off: number } | null = null;
  for (const totalAmount of figures) {
    for (const quantity of figures) {
      for (const pricePerUnit of figures) {
        if (totalAmount === quantity || totalAmount === pricePerUnit || quantity === pricePerUnit)
          continue;
        // Only the volume may have a third decimal.
        if (!/\.\d\d$/.test(totalAmount) || !/\.\d\d$/.test(pricePerUnit)) continue;
        // Numbers only to pick the fit; the form gets the strings as read.
        const [amount, volume, rate] = [totalAmount, quantity, pricePerUnit].map(Number);
        if (amount < 1 || volume < 0.5 || rate < minRate || rate > maxRate) continue;
        // The display rounds the volume (±0.005) and the amount (±0.005); a hair more for floats.
        const off = Math.abs(volume * rate - amount);
        if (off <= rate * 0.005 + 0.006 && (!best || off < best.off)) {
          best = { reading: { totalAmount, quantity, pricePerUnit }, off };
        }
      }
    }
  }
  return best?.reading ?? null;
}

/**
 * The odometer among a dashboard's numbers (trip meters, range, clock): the closest at or above the
 * vehicle's last reading, however far (the form says to check a big jump). With no reading yet
 * (0 km), the largest. Never past 999,999, what an odometer can show. Only a reading on two lines,
 * so read twice (two attempts on the photo): nothing checks an odometer the way volume × rate
 * checks a pump, and one misread digit ("93308" for "91308") would still pass.
 */
export function readOdometer(text: string, lastKm: number): string | null {
  const lines = new Map<number, number>();
  for (const line of text.split("\n")) {
    for (const km of new Set(numbersIn(line).map((token) => parseInt(token, 10)))) {
      if (km >= lastKm && km <= 999_999) lines.set(km, (lines.get(km) ?? 0) + 1);
    }
  }
  const readings = [...lines].filter(([, count]) => count >= 2).map(([km]) => km);
  if (readings.length === 0) return null;
  return String(lastKm > 0 ? Math.min(...readings) : Math.max(...readings));
}
