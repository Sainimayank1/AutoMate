import { captureGapMinutes, distanceM, rateCandidates } from "@automate/shared";
import { describe, expect, it } from "vitest";

const onTime: Parameters<typeof rateCandidates>[1] = {
  filledAt: "2026-10-18T13:10:00.000Z",
  locationCapturedAt: "2026-10-18T13:12:00.000Z",
  locationAccuracyM: 20,
};
const rated = (distances: number[], fill = onTime) =>
  rateCandidates(
    distances.map((distanceM) => ({ distanceM })),
    fill,
  ).map(({ distanceM, confidence }) => [distanceM, confidence]);

describe("distanceM", () => {
  it("measures in whole metres", () => {
    expect(
      distanceM(
        { latitude: 28.4672, longitude: 77.0647 },
        { latitude: 28.4672, longitude: 77.0647 },
      ),
    ).toBe(0);
    // 0.001° of latitude is about 111 m.
    expect(
      distanceM(
        { latitude: 28.4672, longitude: 77.0647 },
        { latitude: 28.4682, longitude: 77.0647 },
      ),
    ).toBe(111);
  });
});

describe("captureGapMinutes", () => {
  it("is the gap either way, or unknown for older fill-ups", () => {
    expect(captureGapMinutes(onTime.filledAt, "2026-10-18T16:10:00.000Z")).toBe(180);
    expect(captureGapMinutes(onTime.filledAt, "2026-10-18T12:40:00.000Z")).toBe(30);
    expect(captureGapMinutes(onTime.filledAt, null)).toBeNull();
  });
});

describe("rateCandidates", () => {
  it("calls the nearest likely only when it's within accuracy and clearly nearest", () => {
    expect(rated([180, 40, 610, 320])).toEqual([
      [40, "LIKELY"],
      [180, "POSSIBLE"],
      [320, "FAR"],
      [610, "FAR"],
    ]);
  });

  it("never picks between pumps close together", () => {
    expect(rated([40, 90])).toEqual([
      [40, "POSSIBLE"],
      [90, "POSSIBLE"],
    ]);
  });

  it("isn't likely when the nearest is beyond the position's accuracy", () => {
    expect(rated([120])).toEqual([[120, "POSSIBLE"]]);
    expect(rated([120], { ...onTime, locationAccuracyM: 80 })).toEqual([[120, "LIKELY"]]);
  });

  it("isn't likely when the position was taken long after the fill-up, or at an unknown time", () => {
    expect(rated([40], { ...onTime, locationCapturedAt: "2026-10-18T16:10:00.000Z" })).toEqual([
      [40, "POSSIBLE"],
    ]);
    expect(rated([40], { ...onTime, locationCapturedAt: null })).toEqual([[40, "POSSIBLE"]]);
  });

  it("widens what counts as near for a poor fix", () => {
    expect(rated([350], { ...onTime, locationAccuracyM: 300 })).toEqual([[350, "LIKELY"]]);
    expect(rated([350])).toEqual([[350, "FAR"]]);
  });
});
