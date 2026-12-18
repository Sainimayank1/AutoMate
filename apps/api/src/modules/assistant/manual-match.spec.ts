import { describe, expect, it } from "vitest";

import { modelWords, pickManual } from "./manual-match";

const manual = (model: string, yearFrom: number | null = null, yearTo: number | null = null) => ({
  model,
  yearFrom,
  yearTo,
});

describe("modelWords", () => {
  it("keeps lower-case words and drops punctuation", () => {
    expect(modelWords("  Victoris ZXi+ (O) ")).toBe("victoris zxi o");
    expect(modelWords("XUV 3XO")).toBe("xuv 3xo");
  });
});

describe("pickManual", () => {
  const vehicle = { model: "Victoris ZXi+", manufacturingYear: 2025 };

  it("matches a model that starts with the manual's words, not a longer word", () => {
    expect(pickManual([manual("victoris")], vehicle)).toEqual(manual("victoris"));
    expect(pickManual([manual("vic")], vehicle)).toBeNull();
    expect(pickManual([manual("victoris zxi")], { ...vehicle, model: "Victoris" })).toBeNull();
  });

  it("keeps the year in range, open ends included", () => {
    expect(pickManual([manual("victoris", 2026)], vehicle)).toBeNull();
    expect(pickManual([manual("victoris", null, 2024)], vehicle)).toBeNull();
    expect(pickManual([manual("victoris", 2025, 2025)], vehicle)).not.toBeNull();
  });

  it("prefers the most specific model, then the newest range", () => {
    const general = manual("victoris");
    const variant = manual("victoris zxi");
    expect(pickManual([general, variant], vehicle)).toBe(variant);
    const older = manual("victoris", 2020, 2024);
    const newer = manual("victoris", 2023);
    expect(pickManual([older, newer, general], { ...vehicle, manufacturingYear: 2024 })).toBe(
      newer,
    );
  });
});
