import { captureGapMinutes, distanceM, rateCandidates } from "@automate/shared";
import { describe, expect, it } from "vitest";

import { Prisma } from "@/generated/prisma/client";

import { type StationGroup, stationStats } from "./fuel-stations.service";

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

describe("stationStats", () => {
  const group = (overrides: Partial<StationGroup>): StationGroup => ({
    vehicleId: "car",
    fuelType: "PETROL",
    visits: 1,
    quantity: new Prisma.Decimal("10.000"),
    totalAmount: new Prisma.Decimal("1000.00"),
    first: new Date("2026-03-12T08:00:00Z"),
    last: new Date("2026-03-12T08:00:00Z"),
    ...overrides,
  });

  it("totals money exactly and keeps litres and kg apart", () => {
    const stats = stationStats([
      group({
        visits: 3,
        quantity: new Prisma.Decimal("92.700"),
        totalAmount: new Prisma.Decimal("9663.01"),
        last: new Date("2026-11-24T08:30:00Z"),
      }),
      group({
        vehicleId: "cng-car",
        fuelType: "CNG",
        visits: 1,
        quantity: new Prisma.Decimal("8.200"),
        totalAmount: new Prisma.Decimal("0.10"),
        first: new Date("2026-02-01T08:00:00Z"),
        last: new Date("2026-02-01T08:00:00Z"),
      }),
      group({
        fuelType: "DIESEL",
        visits: 1,
        quantity: new Prisma.Decimal("0.200"),
        totalAmount: new Prisma.Decimal("0.20"),
        last: new Date("2026-05-01T08:00:00Z"),
      }),
    ]);
    expect(stats).toMatchObject({
      visits: 5,
      totalAmount: "9663.31",
      averageAmount: "1932.66",
      firstVisit: "2026-02-01T08:00:00.000Z",
      lastVisit: "2026-11-24T08:30:00.000Z",
    });
    // Petrol and diesel are both litres; CNG's kg stays its own line.
    expect(stats.quantities).toEqual([
      { unit: "L", visits: 4, total: "92.900", average: "23.225" },
      { unit: "kg", visits: 1, total: "8.200", average: "8.200" },
    ]);
  });

  it("orders vehicles by visits, then the latest visit", () => {
    const stats = stationStats([
      group({ vehicleId: "old", last: new Date("2026-01-01T00:00:00Z") }),
      group({ vehicleId: "busy", visits: 4 }),
      group({ vehicleId: "recent", last: new Date("2026-06-01T00:00:00Z") }),
    ]);
    expect(stats.vehicles.map((vehicle) => vehicle.vehicleId)).toEqual(["busy", "recent", "old"]);
    expect(stats.vehicles[0]).toEqual({
      vehicleId: "busy",
      visits: 4,
      totalAmount: "1000.00",
      lastVisit: "2026-03-12T08:00:00.000Z",
    });
  });

  it("has nothing to average without visits", () => {
    expect(stationStats([])).toEqual({
      visits: 0,
      totalAmount: "0.00",
      averageAmount: null,
      quantities: [],
      firstVisit: null,
      lastVisit: null,
      vehicles: [],
    });
  });
});
