/** Reading a fill-up from photos of the pump display and the odometer, on this device. */

import { type Look, LOOKS } from "./ocr/paddle";

export type PumpReading = { totalAmount: string; quantity: string; pricePerUnit: string };

let reader: Worker | null = null;
let nextId = 0;

/**
 * The digits in a photo, one text line per line, read by PaddleOCR in a worker
 * (`ocr/reader.worker.ts`). The models load on first use and stay for the session; the photo
 * itself never leaves the device.
 */
export async function readDigits(photo: HTMLCanvasElement | File, look: Look): Promise<string> {
  const bitmap = await createImageBitmap(photo);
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
    worker.postMessage({ id, photo: bitmap, look }, [bitmap]);
  });
}

/**
 * What `parse` finds in a photo: read as taken, then in each other look until `parse` finds its
 * numbers in everything read so far. A clear photo takes one read; a hard one up to four.
 */
export async function scanPhoto<T>(
  photo: HTMLCanvasElement | File,
  parse: (text: string) => T | null,
): Promise<T | null> {
  let text = "";
  for (const look of LOOKS) {
    text += `\n${await readDigits(photo, look)}`;
    const found = parse(text);
    if (found) return found;
  }
  return null;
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

/**
 * Amount, volume and rate: the three figures on the display where volume × rate ≈ amount, which
 * also tells which is which. Three different figures: the same digits read twice ("123", "1.23")
 * count once. Null when no three fit.
 */
export function readPump(text: string): PumpReading | null {
  const byDigits = new Map<string, string>();
  for (const token of numbersIn(text)) {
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
        // Numbers only to pick the fit; the form gets the strings as read.
        const [amount, volume, rate] = [totalAmount, quantity, pricePerUnit].map(Number);
        if (amount < 1 || volume < 0.5 || rate < 5 || rate > 300) continue;
        // The display rounds the volume (±0.005), so the amount may be off by about rate × 0.01.
        const off = Math.abs(volume * rate - amount);
        if (off <= rate * 0.01 && (!best || off < best.off)) {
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
 * (0 km), the largest. Never past 999,999, what an odometer can show.
 */
export function readOdometer(text: string, lastKm: number): string | null {
  const readings = numbersIn(text)
    .map((token) => parseInt(token, 10))
    .filter((km) => km >= lastKm && km <= 999_999);
  if (readings.length === 0) return null;
  return String(lastKm > 0 ? Math.min(...readings) : Math.max(...readings));
}
