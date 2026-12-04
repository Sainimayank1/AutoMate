import {
  distanceFromKm,
  distanceToKm,
  efficiencyFromKmPerLitre,
  efficiencyToKmPerLitre,
  EfficiencyUnit,
  perDistanceFromPerKm,
  perUnitFromKm,
  perUnitToKm,
  priceFromPerLitre,
  priceToPerLitre,
  volumeFromLitres,
  volumeToLitres,
} from "@automate/shared";
import { describe, expect, it } from "vitest";

describe("unit conversions", () => {
  it("converts km and miles exactly (1 mi = 1.609344 km)", () => {
    expect(distanceFromKm(10_000, "MI", 0)).toBe("6214");
    expect(distanceFromKm("10000", "MI", 1)).toBe("6213.7");
    expect(distanceToKm(100, "MI", 4)).toBe("160.9344");
    expect(distanceToKm("6000", "MI", 0)).toBe("9656");
    expect(distanceFromKm("12500", "KM", 1)).toBe("12500.0");
    expect(distanceToKm(distanceFromKm("160.9344", "MI", 6)!, "MI", 4)).toBe("160.9344");
  });

  it("keeps US and imperial gallons apart", () => {
    expect(volumeFromLitres("37.854", "US_GAL", 3)).toBe("10.000");
    expect(volumeFromLitres("45.4609", "IMP_GAL", 3)).toBe("10.000");
    expect(volumeToLitres(10, "US_GAL", 3)).toBe("37.854");
    expect(volumeToLitres(10, "IMP_GAL", 3)).toBe("45.461");
    expect(volumeFromLitres("35.42", "L", 2)).toBe("35.42");
  });

  it("converts fuel prices per volume, so a gallon costs its litres", () => {
    expect(priceFromPerLitre("104.32", "US_GAL", 2)).toBe("394.89");
    const perLitre = priceToPerLitre("3.459", "US_GAL", 6)!;
    expect(perLitre).toBe("0.913771");
    expect(priceFromPerLitre(perLitre, "US_GAL", 3)).toBe("3.459");
  });

  it("converts fuel economy both ways", () => {
    expect(efficiencyFromKmPerLitre(10, EfficiencyUnit.MPG_US, 2)).toBe("23.52");
    expect(efficiencyFromKmPerLitre(10, EfficiencyUnit.MPG_UK, 2)).toBe("28.25");
    expect(efficiencyFromKmPerLitre("15.5", EfficiencyUnit.L_PER_100KM, 1)).toBe("6.5");
    expect(efficiencyFromKmPerLitre("15.5", EfficiencyUnit.KM_PER_L, 1)).toBe("15.5");
    expect(efficiencyToKmPerLitre("23.52", EfficiencyUnit.MPG_US, 2)).toBe("10.00");
    expect(efficiencyToKmPerLitre("28.25", EfficiencyUnit.MPG_UK, 2)).toBe("10.00");
    expect(efficiencyToKmPerLitre("6.5", EfficiencyUnit.L_PER_100KM, 2)).toBe("15.38");
  });

  it("gives kg and kWh economy per distance or per 100 of it", () => {
    expect(perUnitFromKm(5, "KM", true, 1)).toBe("20.0");
    expect(perUnitFromKm(5, "MI", true, 1)).toBe("32.2");
    expect(perUnitFromKm(5, "MI", false, 1)).toBe("3.1");
    expect(perUnitToKm("20", "KM", true, 1)).toBe("5.0");
    expect(perUnitToKm("32.19", "MI", true, 2)).toBe("5.00");
    expect(perUnitToKm("3.1", "MI", false, 2)).toBe("4.99");
  });

  it("gives money per mile from money per km", () => {
    expect(perDistanceFromPerKm("6.50", "MI", 2)).toBe("10.46");
    expect(perDistanceFromPerKm("6.50", "KM", 2)).toBe("6.50");
  });

  it("rounds once, half away from zero, and never shows -0", () => {
    expect(distanceFromKm("0.804672", "MI", 0)).toBe("1");
    expect(distanceFromKm("-0.804672", "MI", 0)).toBe("-1");
    expect(distanceFromKm("-0.1", "MI", 0)).toBe("0");
    expect(distanceFromKm(1e-7, "KM", 3)).toBe("0.000");
  });

  it("refuses what isn't a number, and economy for nothing", () => {
    for (const value of ["abc", "", "1,000", Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(distanceFromKm(value, "MI", 1)).toBeNull();
      expect(volumeToLitres(value, "US_GAL", 3)).toBeNull();
    }
    for (const value of [0, "-12", "0.000"]) {
      expect(efficiencyFromKmPerLitre(value, EfficiencyUnit.L_PER_100KM, 1)).toBeNull();
      expect(efficiencyToKmPerLitre(value, EfficiencyUnit.MPG_US, 1)).toBeNull();
      expect(perUnitFromKm(value, "KM", true, 1)).toBeNull();
    }
  });
});
