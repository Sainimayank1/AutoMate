import {
  DEFAULT_REGIONAL,
  isTimeZone,
  regionalPreferencesSchema,
  SUPPORTED_CURRENCIES,
  SUPPORTED_LOCALES,
  updatePreferencesSchema,
} from "@automate/shared";
import { describe, expect, it } from "vitest";

describe("regional preferences", () => {
  it("keeps India as the default", () => {
    expect(DEFAULT_REGIONAL).toEqual({
      locale: "en-IN",
      currency: "INR",
      distanceUnit: "KM",
      volumeUnit: "L",
      efficiencyUnit: "KM_PER_L",
      dateFormat: "DMY",
      timeZone: "Asia/Kolkata",
    });
    expect(regionalPreferencesSchema.parse(DEFAULT_REGIONAL)).toEqual(DEFAULT_REGIONAL);
  });

  it("offers only currencies with two minor units, as money is stored", () => {
    for (const currency of SUPPORTED_CURRENCIES) {
      const { maximumFractionDigits } = new Intl.NumberFormat("en-US", {
        style: "currency",
        currency,
      }).resolvedOptions();
      expect([currency, maximumFractionDigits]).toEqual([currency, 2]);
    }
  });

  it("offers only locales the runtime formats", () => {
    expect(Intl.NumberFormat.supportedLocalesOf([...SUPPORTED_LOCALES])).toEqual([
      ...SUPPORTED_LOCALES,
    ]);
  });

  it("takes IANA zones as spelt and refuses anything else", () => {
    for (const zone of ["Asia/Kolkata", "Asia/Calcutta", "America/New_York", "Etc/GMT+5", "UTC"]) {
      expect([zone, isTimeZone(zone)]).toEqual([zone, true]);
    }
    for (const zone of ["Mars/Olympus", "+05:30", "IST", "", "america/new_york", "Asia/Kolkata;"]) {
      expect([zone, isTimeZone(zone)]).toEqual([zone, false]);
    }
  });

  it("changes only the fields sent and refuses unsupported values", () => {
    expect(
      updatePreferencesSchema.parse({ regional: { timeZone: " Europe/London " } }).regional,
    ).toEqual({ timeZone: "Europe/London" });
    for (const regional of [
      { currency: "JPY" },
      { currency: "usd" },
      { locale: "xx-XX" },
      { distanceUnit: "LEAGUES" },
      { volumeUnit: "GAL" },
      { timeZone: "Mars/Olympus" },
    ]) {
      expect(updatePreferencesSchema.safeParse({ regional }).success).toBe(false);
    }
  });
});
