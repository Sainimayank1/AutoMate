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

  it("finds nothing below the last reading or implausibly far above it", () => {
    expect(readOdometer("44000 99999", 45_000)).toBeNull();
  });

  it("takes the largest number for a vehicle with no reading yet", () => {
    expect(readOdometer("12 845 1045", 0)).toBe("1045");
  });
});
