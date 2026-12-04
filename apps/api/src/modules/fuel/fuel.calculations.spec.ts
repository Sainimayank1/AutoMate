import { fuelTotal, FuelType, isFuelTotalPlausible, MileageStatus } from "@automate/shared";
import { describe, expect, it } from "vitest";

import { Prisma } from "@/generated/prisma/client";

import { computeMileage, type FuelFill, fuelInWindow, summarize } from "./fuel.calculations";

const IST = "Asia/Kolkata";

let sequence = 0;
/** A fill-up; `quantity` in litres, `price` per litre, at the given day of 2026 (UTC noon). */
function fill(
  date: string,
  odometerKm: number,
  quantity: string,
  options: Partial<Pick<FuelFill, "isFullTank" | "missedPrevious" | "fuelType">> & {
    price?: string;
  } = {},
): FuelFill {
  const { price = "100", ...flags } = options;
  return {
    id: `fill-${++sequence}`,
    filledAt: new Date(`${date}T12:00:00.000Z`),
    odometerKm,
    fuelType: FuelType.PETROL,
    quantity: new Prisma.Decimal(quantity),
    totalAmount: new Prisma.Decimal(quantity).times(price),
    isFullTank: true,
    missedPrevious: false,
    ...flags,
  };
}

const statuses = (fills: FuelFill[]) => {
  const { perFill } = computeMileage(fills);
  return fills.map((item) => perFill.get(item.id)!.status);
};
const mileageOf = (fills: FuelFill[], target: FuelFill) =>
  computeMileage(fills).perFill.get(target.id)!.mileage?.toFixed(2) ?? null;

describe("computeMileage", () => {
  it("measures between two full tanks", () => {
    const first = fill("2026-09-01", 1000, "30");
    const second = fill("2026-09-15", 1500, "25");
    const { perFill } = computeMileage([first, second]);

    expect(perFill.get(first.id)).toMatchObject({
      status: MileageStatus.BASELINE,
      distanceKm: null,
    });
    expect(perFill.get(second.id)).toMatchObject({
      status: MileageStatus.CALCULATED,
      distanceKm: 500,
    });
    expect(mileageOf([first, second], second)).toBe("20.00");
  });

  it("rolls partial fills into the next full tank", () => {
    const fills = [
      fill("2026-09-01", 1000, "30"),
      fill("2026-09-08", 1200, "10", { isFullTank: false }),
      fill("2026-09-15", 1500, "15"),
    ];
    expect(statuses(fills)).toEqual([
      MileageStatus.BASELINE,
      MileageStatus.ROLLED_IN,
      MileageStatus.CALCULATED,
    ]);
    // 500 km on 10 + 15 L, not 300 km on 15 L.
    expect(mileageOf(fills, fills[2]!)).toBe("20.00");
  });

  it("never counts partial fills with no full tank before them", () => {
    const fills = [
      fill("2026-09-01", 900, "12", { isFullTank: false }),
      fill("2026-09-05", 1000, "20"),
      fill("2026-09-15", 1500, "25"),
    ];
    expect(statuses(fills)).toEqual([
      MileageStatus.EXCLUDED,
      MileageStatus.BASELINE,
      MileageStatus.CALCULATED,
    ]);
    expect(mileageOf(fills, fills[2]!)).toBe("20.00");
  });

  it("leaves partial fills after the last full tank pending", () => {
    const fills = [
      fill("2026-09-01", 1000, "30"),
      fill("2026-09-08", 1200, "10", { isFullTank: false }),
    ];
    expect(statuses(fills)).toEqual([MileageStatus.BASELINE, MileageStatus.PENDING]);
  });

  it("restarts the sequence after a missed fill-up instead of overstating mileage", () => {
    const fills = [
      fill("2026-09-01", 1000, "30"),
      fill("2026-09-08", 1200, "10", { isFullTank: false }),
      fill("2026-09-20", 1900, "28", { missedPrevious: true }),
      fill("2026-09-30", 2400, "25"),
    ];
    expect(statuses(fills)).toEqual([
      MileageStatus.BASELINE,
      MileageStatus.EXCLUDED,
      MileageStatus.BASELINE,
      MileageStatus.CALCULATED,
    ]);
    expect(mileageOf(fills, fills[3]!)).toBe("20.00");
  });

  it("restarts when the fuel changes (bi-fuel CNG)", () => {
    const fills = [
      fill("2026-09-01", 1000, "8", { fuelType: FuelType.CNG }),
      fill("2026-09-03", 1100, "5", { fuelType: FuelType.PETROL, isFullTank: false }),
      fill("2026-09-10", 1300, "7", { fuelType: FuelType.CNG }),
      fill("2026-09-17", 1500, "8", { fuelType: FuelType.CNG }),
    ];
    expect(statuses(fills)).toEqual([
      MileageStatus.BASELINE,
      MileageStatus.EXCLUDED,
      MileageStatus.BASELINE,
      MileageStatus.CALCULATED,
    ]);
    expect(mileageOf(fills, fills[3]!)).toBe("25.00");
  });

  it("gives no mileage for a full tank at the same reading", () => {
    const fills = [fill("2026-09-01", 1000, "30"), fill("2026-09-01", 1000, "2")];
    expect(statuses(fills)).toEqual([MileageStatus.BASELINE, MileageStatus.BASELINE]);
  });

  it("works on history in any order and rounds to 2 decimals", () => {
    const first = fill("2026-09-01", 1000, "30");
    const second = fill("2026-09-15", 1548, "32.4");
    expect(mileageOf([second, first], second)).toBe("16.91"); // 548 / 32.4 = 16.9135…
  });
});

describe("summarize", () => {
  const now = new Date("2026-11-27T06:00:00.000Z");

  it("weights the average by fuel, ranks best and worst, and prices per km", () => {
    const fills = [
      fill("2026-09-01", 1000, "40", { price: "100" }),
      fill("2026-09-15", 1300, "20", { price: "100" }), // 15.00 km/L
      fill("2026-09-30", 1500, "10", { price: "110" }), // 20.00 km/L
    ];
    const summary = summarize(fills, FuelType.PETROL, IST, now);

    // (300 + 200) km / (20 + 10) L = 16.67, not the mean of 15 and 20 (17.50).
    expect(summary.averageMileage).toBe("16.67");
    expect(summary.mileageSequences).toBe(2);
    expect(summary.bestMileage).toEqual({
      date: fills[2]!.filledAt.toISOString(),
      mileage: "20.00",
    });
    expect(summary.worstMileage).toEqual({
      date: fills[1]!.filledAt.toISOString(),
      mileage: "15.00",
    });
    expect(summary.lastMileage?.mileage).toBe("20.00");
    // (2000 + 1100) / 500 km; the baseline's 4000 isn't fuel used in a measured sequence.
    expect(summary.costPerKm).toBe("6.20");
    expect(summary.totalSpend).toBe("7100.00");
    expect(summary.averagePrice).toBe("101.4286"); // 7100 / 70 L, to 4 decimals
    expect(summary.trend.map((point) => point.mileage)).toEqual(["15.00", "20.00"]);
  });

  it("counts this month in IST", () => {
    const fills = [
      { ...fill("2026-10-31", 1000, "10"), filledAt: new Date("2026-10-31T19:00:00.000Z") }, // 1 Nov, 00:30 IST
      { ...fill("2026-10-31", 900, "5"), filledAt: new Date("2026-10-31T18:00:00.000Z") }, // 31 Oct, 23:30 IST
    ];
    expect(summarize(fills, FuelType.PETROL, IST, now).thisMonth).toEqual({
      spend: "1000.00",
      fillCount: 1,
      quantity: "10.000",
    });
  });

  it("uses the primary fuel for quantity, price and mileage, and every fuel for spend", () => {
    const fills = [
      fill("2026-11-01", 1000, "8", { fuelType: FuelType.CNG, price: "90" }),
      fill("2026-11-10", 1200, "8", { fuelType: FuelType.CNG, price: "90" }),
      fill("2026-11-12", 1250, "5", { fuelType: FuelType.PETROL, isFullTank: false, price: "100" }),
    ];
    const summary = summarize(fills, FuelType.CNG, IST, now);
    expect(summary).toMatchObject({
      fuelType: FuelType.CNG,
      totalQuantity: "16.000",
      averagePrice: "90.00",
      averageMileage: "25.00",
      totalSpend: "1940.00",
      thisMonth: { spend: "1940.00", fillCount: 3, quantity: "16.000" },
    });
  });

  it("reports nothing it can't support on an empty or unmeasured history", () => {
    expect(summarize([], FuelType.PETROL, IST, now)).toMatchObject({
      fillCount: 0,
      totalSpend: "0.00",
      averagePrice: null,
      averageMileage: null,
      lastMileage: null,
      bestMileage: null,
      worstMileage: null,
      costPerKm: null,
      trend: [],
    });
    expect(
      summarize([fill("2026-11-01", 1000, "30")], FuelType.PETROL, IST, now).averageMileage,
    ).toBeNull();
  });
});

describe("fuel amount (shared)", () => {
  it("multiplies exactly and rounds half-up to paise", () => {
    expect(fuelTotal("32.4", "104.32")).toBe("3379.97"); // 3379.968
    expect(fuelTotal("1", "0.005")).toBe("0.01"); // half-up
    expect(fuelTotal("1", "0.004")).toBe("0.00");
    expect(fuelTotal("9999.999", "9999.999")).toBe("99999980.00");
  });

  it("accepts pump rounding but not typos", () => {
    expect(isFuelTotalPlausible("3380", "32.4", "104.32")).toBe(true);
    expect(isFuelTotalPlausible("2000", "19.17", "104.32")).toBe(true); // filled "₹2,000 worth"
    expect(isFuelTotalPlausible("3480", "32.4", "104.32")).toBe(false);
    expect(isFuelTotalPlausible("338", "32.4", "104.32")).toBe(false);
  });
});

describe("fuelInWindow", () => {
  it("counts a full-tank cycle in the window it closes in, across the boundary", () => {
    const fills = [
      fill("2026-10-28", 7000, "30"), // opens the first cycle (October)
      fill("2026-11-05", 7400, "25"), // closes 7000 → 7400: 400 km on 25 L, in November
      fill("2026-11-20", 7900, "20", { isFullTank: false }), // partial: rolls into the next
      fill("2026-12-02", 8200, "30"), // closes 7400 → 8200 in December, outside the window
    ];
    const november = fuelInWindow(
      fills,
      FuelType.PETROL,
      { from: "2026-11-01", to: "2026-11-30" },
      IST,
    );
    expect(november.mileage?.toFixed(2)).toBe("16.00");
    expect(november.cycles).toBe(1);
    expect(november.quantity.toFixed(2)).toBe("45.00"); // bought in November: 25 + 20 L
    expect(november.spend.toFixed(2)).toBe("4500.00");
    expect(november.costPerKm?.toFixed(2)).toBe("6.25"); // 2,500 ÷ 400 km
    // The latest cycle by the end of November, and the trend up to then (not December's).
    expect(november.latest?.mileage).toBe("16.00");
    expect(november.trend.map((point) => point.mileage)).toEqual(["16.00"]);
    const october = fuelInWindow(
      fills,
      FuelType.PETROL,
      { from: "2026-10-01", to: "2026-10-31" },
      IST,
    );
    expect(october).toMatchObject({ mileage: null, cycles: 0 });
  });

  it("uses the IST day: a fill-up at 00:30 IST on 1 Nov belongs to November", () => {
    const late = {
      ...fill("2026-10-31", 7400, "25"),
      filledAt: new Date("2026-10-31T19:00:00.000Z"),
    };
    const window = fuelInWindow(
      [fill("2026-10-20", 7000, "30"), late],
      FuelType.PETROL,
      {
        from: "2026-11-01",
        to: "2026-11-30",
      },
      IST,
    );
    expect(window.cycles).toBe(1);
  });
});
