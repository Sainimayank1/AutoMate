/** Reading a fill-up from photos of the pump display and the odometer, on this device. */

export type PumpReading = { totalAmount: string; quantity: string; pricePerUnit: string };

/**
 * The digits in a photo. tesseract.js is loaded on first use; its worker, engine and English data
 * come from its CDN and are cached by the browser. The photo itself never leaves the device.
 */
export async function readDigits(photo: HTMLCanvasElement | File): Promise<string> {
  const { createWorker, PSM } = await import("tesseract.js");
  const worker = await createWorker("eng");
  try {
    await worker.setParameters({
      tessedit_char_whitelist: "0123456789.",
      tessedit_pageseg_mode: PSM.SPARSE_TEXT,
    });
    return (await worker.recognize(photo)).data.text;
  } finally {
    await worker.terminate();
  }
}

/** Numbers in OCR text, as read ("3380.00", "045231"). */
const numbersIn = (text: string) => text.match(/\d+(?:\.\d+)?/g) ?? [];

/** The number, and with the two decimals a pump shows, in case the photo lost the point. */
const withDecimals = (token: string) =>
  token.includes(".") || token.length < 3
    ? [token]
    : [token, `${token.slice(0, -2)}.${token.slice(-2)}`];

/**
 * Amount, volume and rate: the three numbers on the display where volume × rate ≈ amount, which
 * also tells which is which. Null when no three fit.
 */
export function readPump(text: string): PumpReading | null {
  const tokens = numbersIn(text).map(withDecimals);
  let best: { reading: PumpReading; off: number } | null = null;
  for (const [a, amounts] of tokens.entries()) {
    for (const [v, volumes] of tokens.entries()) {
      for (const [r, rates] of tokens.entries()) {
        if (a === v || a === r || v === r) continue;
        for (const totalAmount of amounts) {
          for (const quantity of volumes) {
            for (const pricePerUnit of rates) {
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
      }
    }
  }
  return best?.reading ?? null;
}

/**
 * The odometer among a dashboard's numbers (trip meters, range, clock): the closest at or above the
 * vehicle's last reading, within 20,000 km. With no reading yet (0 km), the largest.
 */
export function readOdometer(text: string, lastKm: number): string | null {
  const readings = numbersIn(text)
    .map((token) => parseInt(token, 10))
    .filter((km) => km >= lastKm && km <= lastKm + 20_000);
  if (readings.length === 0) return null;
  return String(lastKm > 0 ? Math.min(...readings) : Math.max(...readings));
}
