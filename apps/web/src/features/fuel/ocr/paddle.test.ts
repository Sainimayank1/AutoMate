import { describe, expect, it } from "vitest";

import {
  decodeDigits,
  DETECTOR_NORM,
  detectorSize,
  findBoxes,
  RECOGNIZER_NORM,
  recognizerWidth,
  restyle,
  stretch,
  toTensor,
} from "./paddle";

describe("detectorSize", () => {
  it("shrinks big photos to 960 px and enlarges small crops to 640, in multiples of 32", () => {
    expect(detectorSize(2048, 1536)).toEqual({ width: 960, height: 736 });
    expect(detectorSize(230, 220)).toEqual({ width: 672, height: 640 });
    // Never past 1280 on the long side, however thin the crop.
    expect(detectorSize(1000, 100).width).toBeLessThanOrEqual(1280);
  });
});

describe("recognizerWidth", () => {
  it("keeps a line's shape at 48 px high, within limits", () => {
    expect(recognizerWidth({ x: 0, y: 0, width: 200, height: 50 })).toBe(192);
    expect(recognizerWidth({ x: 0, y: 0, width: 2, height: 50 })).toBe(16);
    expect(recognizerWidth({ x: 0, y: 0, width: 50_000, height: 10 })).toBe(1600);
  });
});

describe("toTensor", () => {
  it("puts channels first in BGR order and normalises them", () => {
    // Two pixels: pure red, then white.
    const data = new Uint8ClampedArray([255, 0, 0, 255, 255, 255, 255, 255]);
    const out = toTensor({ data, width: 2, height: 1 }, RECOGNIZER_NORM);
    // Blue plane, green plane, red plane; (v / 255 − 0.5) / 0.5.
    expect([...out]).toEqual([-1, 1, -1, 1, 1, 1]);
    const detector = toTensor({ data, width: 2, height: 1 }, DETECTOR_NORM);
    expect(detector[4]).toBeCloseTo((1 - 0.406) / 0.225);
  });
});

describe("restyle", () => {
  it("turns pixels into a negative, the blue channel or a grey negative, keeping alpha", () => {
    const look = (name: Parameters<typeof restyle>[1]) => {
      const data = new Uint8ClampedArray([200, 100, 50, 255]);
      restyle({ data, width: 1, height: 1 }, name);
      return [...data];
    };
    expect(look("photo")).toEqual([200, 100, 50, 255]);
    expect(look("negative")).toEqual([55, 155, 205, 255]);
    expect(look("blue")).toEqual([50, 50, 50, 255]);
    // 255 − (0.299 × 200 + 0.587 × 100 + 0.114 × 50) = 131.2
    expect(look("grey negative")).toEqual([131, 131, 131, 255]);
  });
});

describe("stretch", () => {
  it("makes a dark photo's darkest and brightest pixels black and white", () => {
    // Greys from 20 to 60: a photo taken in the dark.
    const data = new Uint8ClampedArray(
      Array.from({ length: 41 }, (_, i) => [20 + i, 20 + i, 20 + i, 255]).flat(),
    );
    stretch({ data, width: 41, height: 1 });
    expect(data[0]).toBe(0);
    expect(data[40 * 4]).toBe(255);
    expect(data[3]).toBe(255); // alpha untouched
  });

  it("leaves a flat area alone", () => {
    const data = new Uint8ClampedArray([100, 100, 100, 255, 103, 103, 103, 255]);
    stretch({ data, width: 2, height: 1 });
    expect([...data]).toEqual([100, 100, 100, 255, 103, 103, 103, 255]);
  });
});

describe("findBoxes", () => {
  const map = (width: number, height: number, fill: [number, number, number, number, number][]) => {
    const prob = new Float32Array(width * height);
    for (const [x0, y0, x1, y1, value] of fill) {
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) prob[y * width + x] = value;
    }
    return prob;
  };

  it("finds each confident area, grown back and scaled to the photo, top to bottom", () => {
    const prob = map(64, 32, [
      [40, 20, 59, 25, 0.9], // lower line
      [4, 4, 23, 9, 0.9], // upper line
      [30, 2, 32, 4, 0.9], // a speck: too few pixels
      [4, 14, 23, 17, 0.4], // above the 0.3 cut but not confident (mean < 0.6)
    ]);
    const boxes = findBoxes(prob, { width: 64, height: 32 }, { width: 128, height: 64 });
    expect(boxes).toHaveLength(2);
    // Pixels 4–23 × 4–9, grown by 20 × 6 × 1.5 / (2 × 26) ≈ 3.46 each side, then doubled:
    // 0.54–27.46 → 1–55 across, 0.54–13.46 → 1–27 down.
    expect(boxes[0]).toEqual({ x: 1, y: 1, width: 54, height: 26 });
    expect(boxes[1]!.y).toBeGreaterThan(boxes[0]!.y);
  });

  it("doesn't join areas across the edge of the map", () => {
    const prob = map(10, 10, [
      [7, 0, 9, 5, 0.9],
      [0, 1, 2, 6, 0.9],
    ]);
    expect(findBoxes(prob, { width: 10, height: 10 }, { width: 10, height: 10 })).toHaveLength(2);
  });
});

describe("decodeDigits", () => {
  /** Scores for steps where `best` gets 1 and everything else 0; 6625 classes like the model. */
  const scores = (best: number[], extra: [number, number, number][] = []) => {
    const classes = 6625;
    const out = new Float32Array(best.length * classes);
    best.forEach((index, step) => (out[step * classes + index] = 1));
    for (const [step, index, value] of extra) out[step * classes + index] = value;
    return { out, steps: best.length, classes };
  };

  it("merges repeats, drops blanks and keeps a repeated digit split by a blank", () => {
    // 8 8 blank 1 . . 0 blank 0 3 → "81.003"
    const { out, steps, classes } = scores([27, 27, 0, 93, 466, 466, 26, 0, 26, 94]);
    expect(decodeDigits(out, steps, classes)).toBe("81.003");
  });

  it("reads an unclear step as the likeliest digit, never a letter", () => {
    // Step 0's best class is a letter (index 3000); among digits, "1" scores highest.
    const { out, steps, classes } = scores([3000, 25], [[0, 93, 0.4]]);
    expect(decodeDigits(out, steps, classes)).toBe("12");
  });

  it("keeps spaces inside a line and trims them at the ends", () => {
    const { out, steps, classes } = scores([6624, 27, 6624, 93, 6624]);
    expect(decodeDigits(out, steps, classes)).toBe("8 1");
  });
});
