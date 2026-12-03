import { describe, expect, it } from "vitest";

import { readOdometer, readPump } from "./scan";

describe("readPump", () => {
  it("tells amount, volume and rate apart by amount ≈ volume × rate", () => {
    expect(readPump("32.40\n104.32\n3380.00", "L")).toEqual({
      totalAmount: "3380.00",
      quantity: "32.40",
      pricePerUnit: "104.32",
    });
  });

  it("puts back decimal points the photo lost", () => {
    expect(readPump("338000 3240 10432", "L")).toEqual({
      totalAmount: "3380.00",
      quantity: "32.40",
      pricePerUnit: "104.32",
    });
  });

  it("closes a gap the reader left inside a number", () => {
    // A segmented "1" stands apart from its neighbours; the decimal point of 100.00 was lost.
    expect(readPump("10000\n123\n8 103", "L")).toEqual({
      totalAmount: "100.00",
      quantity: "1.23",
      pricePerUnit: "81.03",
    });
  });

  it("never takes a figure without its decimals, or the same digits twice", () => {
    // 1.23 × 100.00 = 123, but "123" is the volume read twice; "8" and "9.8" lack a pump's decimals.
    expect(readPump("123\n1.23\n100.00\n9.8\n8", "L")).toBeNull();
    // Reads of the same photo in other looks add the figures the first one missed.
    expect(readPump("8103\n00.00\n123\n9.8 03\n10000", "L")).toEqual({
      totalAmount: "100.00",
      quantity: "1.23",
      pricePerUnit: "81.03",
    });
  });

  it("allows only the display's rounding between volume × rate and the amount", () => {
    // 1.23 L × 81.03 = 99.67: within 1.23 ± 0.005 L of ₹100.00.
    expect(readPump("100.00\n1.23\n81.03", "L")).not.toBeNull();
    // 1.00 L × 108.88 = 108.88, ₹0.80 from 108.08: no rounding explains that.
    expect(readPump("108.08\n1.00\n108.88", "L")).toBeNull();
  });

  it("ignores stray digits and gives up when nothing fits", () => {
    expect(readPump("8 2000.00 19.17 104.32 1", "L")).toEqual({
      totalAmount: "2000.00",
      quantity: "19.17",
      pricePerUnit: "104.32",
    });
    expect(readPump("12 345 0", "L")).toBeNull();
    expect(readPump("", "L")).toBeNull();
  });
});

describe("readOdometer", () => {
  /** The same text from two attempts on the photo, as `scanPhoto` joins them. */
  const twice = (text: string) => `${text}\n${text}`;

  it("takes the reading closest above the last one, past the trip meter and clock", () => {
    expect(readOdometer(twice("1045\n045231\n312.4\n350"), 45_000)).toBe("45231");
  });

  it("trusts a reading only when two attempts agree on it", () => {
    expect(readOdometer("091308", 90_000)).toBeNull();
    // A misread digit in one attempt loses to the reading the other two agree on.
    expect(readOdometer("093308\n091308\n091308", 90_000)).toBe("91308");
    expect(readOdometer("093308\n097308", 90_000)).toBeNull();
  });

  it("finds nothing below the last reading or longer than an odometer", () => {
    expect(readOdometer(twice("44000 1234567"), 45_000)).toBeNull();
  });

  it("still reads an odometer far above the last reading, for the form to question", () => {
    expect(readOdometer(twice("60\n180\n091308"), 10_000)).toBe("91308");
  });

  it("reads an odometer split by a gap, past the dial's numbers", () => {
    expect(readOdometer(twice("60\n120\n180\n09 1308"), 90_000)).toBe("91308");
  });

  it("takes the largest number for a vehicle with no reading yet", () => {
    expect(readOdometer(twice("12 845 1045"), 0)).toBe("1045");
    // However high: a used car's first reading, past the dial's 180.
    expect(readOdometer(twice("60\n120\n180\n091308"), 0)).toBe("91308");
  });
});
