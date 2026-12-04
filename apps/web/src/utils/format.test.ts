import { DEFAULT_REGIONAL } from "@automate/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { lengthBandLabel } from "@/features/trips/constants";
import { useRegionalStore } from "@/stores/regional-store";
import {
  datePattern,
  distanceLabel,
  distanceValue,
  efficiencyLabel,
  EMPTY_VALUE,
  formatCostPerDistance,
  formatCurrency,
  formatCurrencyCompact,
  formatDate,
  formatDateRange,
  formatDateTime,
  formatDistance,
  formatEfficiency,
  formatFileSize,
  formatNumber,
  formatPricePerVolume,
  formatRegistration,
  formatVolume,
  numberSeparators,
  volumeLabel,
} from "@/utils/format";

describe("Indian formatters", () => {
  it("formats rupees with lakh grouping", () => {
    expect(formatCurrency(125000)).toBe("₹1,25,000.00");
    expect(formatCurrency(12345678.9)).toBe("₹1,23,45,678.90");
    expect(formatCurrency(0)).toBe("₹0.00");
  });

  it("shortens rupees for chart axes in lakh and crore", () => {
    expect(formatCurrencyCompact(850)).toBe("₹850");
    expect(formatCurrencyCompact(45000)).toBe("₹45K");
    expect(formatCurrencyCompact(120000)).toBe("₹1.2L");
    expect(formatCurrencyCompact("11000000")).toBe("₹1.1Cr");
    expect(formatCurrencyCompact(null)).toBe("—");
  });

  it("formats decimal strings exactly, without float rounding", () => {
    expect(formatCurrency("125000.10")).toBe("₹1,25,000.10");
    expect(formatCurrency("0.105")).toBe("₹0.11");
  });

  it("formats numbers and units", () => {
    expect(formatNumber(1250000)).toBe("12,50,000");
    expect(formatDistance(12500)).toBe("12,500 km");
    expect(formatVolume("35.42")).toBe("35.42 L");
    expect(formatEfficiency(15.5)).toBe("15.5 km/L");
    expect(formatEfficiency(15)).toBe("15.0 km/L");
    expect(formatVolume("8.5", "kg")).toBe("8.5 kg");
    expect(formatEfficiency("24.18", "km/kg")).toBe("24.2 km/kg");
  });

  it("formats dates as DD/MM/YYYY, instants in the account's zone (India)", () => {
    expect(formatDate("2026-11-27")).toBe("27/11/2026");
    expect(formatDate("2026-01-05T10:00:00Z")).toBe("05/01/2026");
    expect(formatDate(new Date("2026-11-26T19:00:00Z"))).toBe("27/11/2026");
    expect(formatDateTime(new Date("2026-11-27T04:00:00Z"))).toBe("27/11/2026, 9:30 AM");
  });

  it("shows a date-only value on its own day west of UTC", () => {
    vi.stubEnv("TZ", "America/New_York");
    try {
      expect(formatDate("2026-08-18")).toBe("18/08/2026");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("shows a dash for missing or invalid values instead of crashing", () => {
    for (const value of [null, undefined, "", "abc", Number.NaN]) {
      expect(formatCurrency(value)).toBe(EMPTY_VALUE);
      expect(formatDistance(value)).toBe(EMPTY_VALUE);
    }
    expect(formatDate("not a date")).toBe(EMPTY_VALUE);
    expect(formatDate(null)).toBe(EMPTY_VALUE);
  });
});

describe("an account's regional preferences", () => {
  afterEach(() => useRegionalStore.setState({ regional: DEFAULT_REGIONAL }));

  it("formats with them once stored, and number inputs group digits their way", () => {
    expect(numberSeparators()).toEqual({ group: ",", decimal: ".", groupStyle: "lakh" });
    expect(datePattern()).toBe("DD/MM/YYYY");
    useRegionalStore.getState().setRegional({
      locale: "en-US",
      currency: "USD",
      distanceUnit: "MI",
      volumeUnit: "US_GAL",
      efficiencyUnit: "MPG_US",
      dateFormat: "MDY",
      timeZone: "America/New_York",
    });
    expect(formatCurrency(1234.56)).toBe("$1,234.56");
    expect(formatDistance("160.9344")).toBe("100 mi");
    expect(formatVolume("37.854")).toBe("10 US gal");
    expect(formatEfficiency("12.1")).toBe("28.5 MPG (US)");
    expect(formatDate("2026-04-12")).toBe("04/12/2026");
    expect(datePattern()).toBe("MM/DD/YYYY");
    expect(numberSeparators()).toEqual({ group: ",", decimal: ".", groupStyle: "thousand" });
    expect([distanceLabel(), volumeLabel(), efficiencyLabel("km/L")]).toEqual([
      "mi",
      "US gal",
      "MPG (US)",
    ]);
    expect(formatCostPerDistance("0.25")).toBe("$0.40");
    expect(formatPricePerVolume("0.913771")).toBe("$3.46");
    expect(distanceValue(100, 0)).toBe(62);
    expect(lengthBandLabel("10_50")).toBe("6–31 mi");
  });

  it("India keeps km, litres and km/L", () => {
    expect([distanceLabel(), volumeLabel(), efficiencyLabel()]).toEqual(["km", "L", "km/L"]);
    expect(formatCostPerDistance("6.5")).toBe("₹6.50");
    expect(lengthBandLabel("UNDER_10")).toBe("Under 10 km");
    expect(lengthBandLabel("300_PLUS")).toBe("300+ km");
  });
});

describe("formatRegistration", () => {
  it("formats Indian plates with hyphens", () => {
    expect(formatRegistration("HR26EV4821")).toBe("HR-26-EV-4821");
    expect(formatRegistration("DL8CAB5678")).toBe("DL-8-CAB-5678");
    expect(formatRegistration("MH124821")).toBe("MH-12-4821");
    expect(formatRegistration("22BH1234AA")).toBe("22-BH-1234-AA");
    expect(formatRegistration("hr 26 ev 4821")).toBe("HR-26-EV-4821");
  });

  it("passes unknown formats through and shows a dash for none", () => {
    expect(formatRegistration("CD123ABC45")).toBe("CD123ABC45");
    expect(formatRegistration(null)).toBe(EMPTY_VALUE);
  });
});

describe("formatDateRange", () => {
  const now = new Date("2026-11-27T12:00:00");
  it("says a period the way people do, with the year only when it's needed", () => {
    expect(formatDateRange({ from: "2026-10-01", to: "2026-10-27" }, now)).toBe("1–27 Oct");
    expect(formatDateRange({ from: "2026-02-28", to: "2026-03-27" }, now)).toBe("28 Feb – 27 Mar");
    expect(formatDateRange({ from: "2025-12-01", to: "2026-01-27" }, now)).toBe(
      "1 Dec 2025 – 27 Jan 2026",
    );
    expect(formatDateRange({ from: "2025-10-01", to: "2025-10-31" }, now)).toBe("1–31 Oct 2025");
    expect(formatDateRange({ from: "2026-12-01", to: "2026-12-01" }, now)).toBe("1 Dec");
  });
});

describe("formatFileSize", () => {
  it("reads like a file manager", () => {
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(284_512)).toBe("278 KB");
    expect(formatFileSize(2_516_582)).toBe("2.4 MB");
  });
});
