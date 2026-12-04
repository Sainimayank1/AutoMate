import {
  createRegionalFormatter,
  DEFAULT_REGIONAL,
  EMPTY_VALUE,
  type RegionalPreferences,
} from "@automate/shared";
import { describe, expect, it } from "vitest";

const india = createRegionalFormatter(DEFAULT_REGIONAL);
const us: RegionalPreferences = {
  locale: "en-US",
  currency: "USD",
  distanceUnit: "MI",
  volumeUnit: "US_GAL",
  efficiencyUnit: "MPG_US",
  dateFormat: "MDY",
  timeZone: "America/New_York",
};
const usa = createRegionalFormatter(us);

describe("India's formats are the ones the app has always shown", () => {
  it("money, numbers and units", () => {
    expect(india.currency(125000)).toBe("₹1,25,000.00");
    expect(india.currency("12345678.9")).toBe("₹1,23,45,678.90");
    expect(india.currency("0.105")).toBe("₹0.11");
    expect(india.currencyCompact(45000)).toBe("₹45K");
    expect(india.currencyCompact(120000)).toBe("₹1.2L");
    expect(india.currencyCompact("11000000")).toBe("₹1.1Cr");
    expect(india.number(1250000)).toBe("12,50,000");
    expect(india.distance(12500)).toBe("12,500 km");
    expect(india.distance("1268.5")).toBe("1,268.5 km");
    expect(india.volume("35.42")).toBe("35.42 L");
    expect(india.volume("8.5", "kg")).toBe("8.5 kg");
    expect(india.efficiency(15)).toBe("15.0 km/L");
    expect(india.efficiency("24.18", "kg")).toBe("24.2 km/kg");
    expect(india.separators).toEqual({ group: ",", decimal: ".", groupStyle: "lakh" });
  });

  it("dates: days as they are, instants in India", () => {
    expect(india.date("2026-11-27")).toBe("27/11/2026");
    // 00:30 in India is still the 26th in UTC.
    expect(india.date("2026-11-26T19:00:00Z")).toBe("27/11/2026");
    expect(india.dateTime(new Date("2026-11-27T04:00:00Z"))).toBe("27/11/2026, 9:30 AM");
    expect(india.dateTime("2026-11-26T18:30:00Z")).toBe("27/11/2026, 12:00 AM");
    expect(india.day("2026-08-18")).toBe("18 Aug 2026");
    expect(india.monthName("2026-08")).toBe("Aug");
  });
});

describe("other accounts", () => {
  it("a US account: dollars, miles, US gallons, MPG and month first", () => {
    expect(usa.currency(1234.56)).toBe("$1,234.56");
    expect(usa.currencyCompact(125000)).toBe("$125K");
    expect(usa.distance("160.9344")).toBe("100 mi");
    expect(usa.distance(10_000)).toBe("6,213.7 mi");
    expect(usa.volume("37.854")).toBe("10 US gal");
    expect(usa.volume("8.5", "kg")).toBe("8.5 kg");
    expect(usa.efficiency("12.1")).toBe("28.5 MPG (US)");
    expect(usa.efficiency(5, "kWh")).toBe("3.1 mi/kWh");
    expect(usa.date("2026-04-12")).toBe("04/12/2026");
    expect(usa.separators).toEqual({ group: ",", decimal: ".", groupStyle: "thousand" });
  });

  it("follows daylight saving in the account's zone", () => {
    // New York moves to EDT at 2 AM on 8 March 2026.
    expect(usa.dateTime("2026-03-08T06:30:00Z")).toBe("03/08/2026, 1:30 AM");
    expect(usa.dateTime("2026-03-08T07:30:00Z")).toBe("03/08/2026, 3:30 AM");
    const london = createRegionalFormatter({ ...DEFAULT_REGIONAL, timeZone: "Europe/London" });
    expect(london.dateTime("2026-01-15T12:00:00Z")).toBe("15/01/2026, 12:00 PM");
    expect(london.dateTime("2026-07-15T12:00:00Z")).toBe("15/07/2026, 1:00 PM");
    // The same instant is a different day either side of midnight.
    expect(usa.date("2026-11-27T03:00:00Z")).toBe("11/26/2026");
    expect(india.date("2026-11-27T03:00:00Z")).toBe("27/11/2026");
  });

  it("decimal commas, imperial gallons, L/100 km and ISO dates", () => {
    const europe = createRegionalFormatter({
      ...DEFAULT_REGIONAL,
      locale: "de-DE",
      currency: "EUR",
      volumeUnit: "IMP_GAL",
      efficiencyUnit: "L_PER_100KM",
      dateFormat: "YMD",
      timeZone: "Europe/Berlin",
    });
    expect(europe.currency(1234.5)).toBe("1.234,50\u00a0€");
    expect(europe.number("1234.56")).toBe("1.234,56");
    expect(europe.volume("45.4609")).toBe("10 imp gal");
    expect(europe.efficiency("15.5")).toBe("6,5 L/100 km");
    expect(europe.efficiency(5, "kWh")).toBe("20,0 kWh/100 km");
    expect(europe.date("2026-11-27")).toBe("2026-11-27");
    expect(europe.separators).toEqual({ group: ".", decimal: ",", groupStyle: "thousand" });
  });

  it("labels, chart values and money per distance or volume in the account's units", () => {
    expect([india.distanceLabel, india.volumeLabel(), india.efficiencyLabel()]).toEqual([
      "km",
      "L",
      "km/L",
    ]);
    expect([usa.distanceLabel, usa.volumeLabel(), usa.efficiencyLabel()]).toEqual([
      "mi",
      "US gal",
      "MPG (US)",
    ]);
    expect([usa.volumeLabel("kWh"), usa.efficiencyLabel("kWh")]).toEqual(["kWh", "mi/kWh"]);
    expect(india.distanceValue("1268.54")).toBe("1268.5");
    expect(usa.distanceValue(100, 0)).toBe("62");
    expect(india.efficiencyValue("15.55")).toBe("15.6");
    expect(usa.efficiencyValue("12.1", "L", 2)).toBe("28.46");
    expect(india.costPerDistance("6.5")).toBe("₹6.50");
    expect(usa.costPerDistance("0.25")).toBe("$0.40");
    expect(india.pricePerVolume("104.320")).toBe("₹104.32");
    expect(usa.pricePerVolume("0.913771")).toBe("$3.46");
    expect(usa.pricePerVolume("18.5", "kWh")).toBe("$18.50");
    expect([india.consumption, usa.consumption]).toEqual([false, false]);
  });

  it("shows a dash for what's missing or invalid", () => {
    for (const formatter of [india, usa]) {
      expect(formatter.currency(null)).toBe(EMPTY_VALUE);
      expect(formatter.distance("abc")).toBe(EMPTY_VALUE);
      expect(formatter.volume(undefined)).toBe(EMPTY_VALUE);
      expect(formatter.efficiency(0)).toBe(formatter === india ? "0.0 km/L" : EMPTY_VALUE);
      expect(formatter.date("2026-02-30")).toBe(EMPTY_VALUE);
      expect(formatter.date("not a date")).toBe(EMPTY_VALUE);
      expect(formatter.dateTime("")).toBe(EMPTY_VALUE);
      expect(formatter.day("2026-13-01")).toBe(EMPTY_VALUE);
      expect(formatter.costPerDistance(null)).toBe(EMPTY_VALUE);
      expect(formatter.distanceValue("abc")).toBeNull();
    }
  });
});
