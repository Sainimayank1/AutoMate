import { captureGapMinutes, distanceM, rateCandidates } from "@automate/shared";
import { describe, expect, it } from "vitest";

import { Prisma } from "@/generated/prisma/client";

import {
  rankStations,
  type StationFill,
  type StationGroup,
  stationMileage,
  stationMonths,
  stationSequences,
  stationStats,
} from "./fuel-stations.service";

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
    stationId: "pump",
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

describe("rankStations", () => {
  const group = (stationId: string, visits: number, spend: string, litres: string, last: string) =>
    ({
      stationId,
      vehicleId: "car",
      fuelType: "PETROL" as const,
      visits,
      quantity: new Prisma.Decimal(litres),
      totalAmount: new Prisma.Decimal(spend),
      first: new Date("2026-01-01T00:00:00Z"),
      last: new Date(last),
    }) satisfies StationGroup;
  const groups = [
    group("busy", 5, "5000.00", "50.000", "2026-03-01T00:00:00Z"),
    group("big", 2, "9000.10", "90.000", "2026-02-01T00:00:00Z"),
    group("tie", 2, "9000.00", "95.000", "2026-01-01T00:00:00Z"),
    group("new", 1, "100.00", "1.000", "2026-06-01T00:00:00Z"),
    // CNG at "new": kg never counts towards litres.
    { ...group("new", 1, "100.00", "200.000", "2026-06-01T00:00:00Z"), fuelType: "CNG" as const },
  ];
  const order = (sort: Parameters<typeof rankStations>[1], unit: "L" | "kg" = "L") =>
    rankStations(groups, sort, unit).map((row) => row.stationId);

  it("ranks by visits, spend, fuel in one unit or the latest visit, ties by visits then spend", () => {
    expect(order("visits")).toEqual(["busy", "big", "tie", "new"]);
    expect(order("spend")).toEqual(["big", "tie", "busy", "new"]);
    expect(order("quantity")).toEqual(["tie", "big", "busy", "new"]);
    expect(order("quantity", "kg")).toEqual(["new", "busy", "big", "tie"]);
    expect(order("recent")).toEqual(["new", "busy", "big", "tie"]);
    expect(rankStations(groups, "visits", "L")[3]!.stats).toMatchObject({
      visits: 2,
      totalAmount: "200.00",
    });
  });
});

describe("stationMonths", () => {
  it("buckets by the account's month and fills the gaps with zero", () => {
    const visit = (at: string, amount: string) => ({
      filledAt: new Date(at),
      totalAmount: new Prisma.Decimal(amount),
    });
    expect(
      stationMonths(
        [
          visit("2026-04-02T05:00:00Z", "300.00"),
          visit("2026-01-10T10:00:00Z", "100.10"),
          // 01:30 on 1 February in India.
          visit("2026-01-31T20:00:00Z", "200.20"),
        ],
        "Asia/Kolkata",
      ),
    ).toEqual([
      { month: "2026-01", visits: 1, totalAmount: "100.10" },
      { month: "2026-02", visits: 1, totalAmount: "200.20" },
      { month: "2026-03", visits: 0, totalAmount: "0.00" },
      { month: "2026-04", visits: 1, totalAmount: "300.00" },
    ]);
    expect(stationMonths([], "Asia/Kolkata")).toEqual([]);
  });
});

describe("station mileage", () => {
  let day = 0;
  const fill = (
    stationId: string,
    odometerKm: number,
    litres: string,
    extra: Partial<StationFill> = {},
  ): StationFill => ({
    id: `f${++day}`,
    vehicleId: "car",
    stationId,
    filledAt: new Date(Date.UTC(2026, 0, day)),
    odometerKm,
    fuelType: "PETROL",
    quantity: new Prisma.Decimal(litres),
    totalAmount: new Prisma.Decimal(litres).times(100),
    isFullTank: true,
    missedPrevious: false,
    ...extra,
  });
  day = 0;
  const history = [
    fill("A", 1000, "30"), // f1: opens 400 km on 25 L → counts for A
    fill("B", 1400, "25"), // f2: opens a tank topped up at A → counts for no station
    fill("A", 1600, "10", { isFullTank: false }), // f3
    fill("C", 1800, "15"), // f4: counts for C
    fill("A", 2200, "30"), // f5: 300 km on 20 L → A
    fill("X", 2500, "20"), // f6
    fill("X", 2900, "25"), // f7
    fill("A", 3300, "25"), // f8: the next fill-up says one was missed → no observation
    fill("A", 3800, "25", { missedPrevious: true }), // f9: 300 km on 20 L → A
    fill("B", 4100, "20"), // f10
  ];

  it("counts a tank for the station it was filled at, top-ups included, never the closing one's", () => {
    const opened = (station: string) =>
      stationSequences(history, station).map((sequence) => sequence.openedBy.id);
    expect(opened("A")).toEqual(["f1", "f5", "f9"]);
    expect(opened("B")).toEqual([]);
    expect(opened("C")).toEqual(["f4"]);
  });

  it("averages distance over fuel, shows nothing below three, and sets the vehicle's own beside it", () => {
    const histories = new Map([["car", history]]);
    expect(stationMileage(histories, "A", () => true)).toEqual([
      {
        vehicleId: "car",
        fuelType: "PETROL",
        fullTanks: 4,
        observations: 3,
        // 1,000 km on 65 L.
        mileage: "15.38",
        // 2,600 km on 170 L over all seven sequences.
        overall: { mileage: "15.29", observations: 7 },
      },
    ]);
    expect(stationMileage(histories, "A", (row) => row.id !== "f9")[0]).toMatchObject({
      fullTanks: 3,
      observations: 2,
      mileage: null,
    });
    expect(stationMileage(histories, "nowhere", () => true)).toEqual([]);
  });
});
