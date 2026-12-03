import { describe, expect, it } from "vitest";

import { readOdometer, readPump } from "./scan";

describe("readPump", () => {
  it("tells amount, volume and rate apart by amount ≈ volume × rate", () => {
    expect(readPump("32.40\n104.32\n3380.00")).toEqual({
      totalAmount: "3380.00",
      quantity: "32.40",
      pricePerUnit: "104.32",
    });
  });

  it("puts back decimal points the photo lost", () => {
    expect(readPump("338000 3240 10432")).toEqual({
      totalAmount: "3380.00",
      quantity: "32.40",
      pricePerUnit: "104.32",
    });
  });

  it("closes a gap the reader left inside a number", () => {
    // A segmented "1" stands apart from its neighbours; the decimal point of 100.00 was lost.
    expect(readPump("10000\n123\n8 103")).toEqual({
      totalAmount: "100.00",
      quantity: "1.23",
      pricePerUnit: "81.03",
    });
  });

  it("never takes a figure without its decimals, or the same digits twice", () => {
    // 1.23 × 100.00 = 123, but "123" is the volume read twice; "8" and "9.8" lack a pump's decimals.
    expect(readPump("123\n1.23\n100.00\n9.8\n8")).toBeNull();
    // Reads of the same photo in other looks add the figures the first one missed.
    expect(readPump("8103\n00.00\n123\n9.8 03\n10000")).toEqual({
      totalAmount: "100.00",
      quantity: "1.23",
      pricePerUnit: "81.03",
    });
  });

  it("ignores stray digits and gives up when nothing fits", () => {
    expect(readPump("8 2000.00 19.17 104.32 1")).toEqual({
      totalAmount: "2000.00",
      quantity: "19.17",
      pricePerUnit: "104.32",
    });
    expect(readPump("12 345 0")).toBeNull();
    expect(readPump("")).toBeNull();
  });
});

describe("readOdometer", () => {
  it("takes the reading closest above the last one, past the trip meter and clock", () => {
    expect(readOdometer("1045\n045231\n312.4\n350", 45_000)).toBe("45231");
  });

  it("finds nothing below the last reading or longer than an odometer", () => {
    expect(readOdometer("44000 1234567", 45_000)).toBeNull();
  });

  it("still reads an odometer far above the last reading, for the form to question", () => {
    expect(readOdometer("60\n180\n091308", 10_000)).toBe("91308");
  });

  it("reads an odometer split by a gap, past the dial's numbers", () => {
    expect(readOdometer("60\n120\n180\n09 1308", 90_000)).toBe("91308");
  });

  it("takes the largest number for a vehicle with no reading yet", () => {
    expect(readOdometer("12 845 1045", 0)).toBe("1045");
    // However high: a used car's first reading, past the dial's 180.
    expect(readOdometer("60\n120\n180\n091308", 0)).toBe("91308");
  });
});
