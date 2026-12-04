import { z } from "zod";

/**
 * Regional preferences (docs/architecture/settings.md): how the account shows and takes money,
 * distances, fuel, dates and times. They never change what's stored: distances stay km, fuel
 * litres (kg, kWh), money the account's currency, calendar dates date-only and instants UTC.
 */

export const DistanceUnit = { KM: "KM", MI: "MI" } as const;
export type DistanceUnit = (typeof DistanceUnit)[keyof typeof DistanceUnit];

/** Liquid fuel only: CNG stays kg and electric kWh. */
export const VolumeUnit = { L: "L", US_GAL: "US_GAL", IMP_GAL: "IMP_GAL" } as const;
export type VolumeUnit = (typeof VolumeUnit)[keyof typeof VolumeUnit];

export const EfficiencyUnit = {
  KM_PER_L: "KM_PER_L",
  MPG_US: "MPG_US",
  MPG_UK: "MPG_UK",
  L_PER_100KM: "L_PER_100KM",
} as const;
export type EfficiencyUnit = (typeof EfficiencyUnit)[keyof typeof EfficiencyUnit];

/** Numeric dates: DD/MM/YYYY, MM/DD/YYYY or YYYY-MM-DD. */
export const DateFormat = { DMY: "DMY", MDY: "MDY", YMD: "YMD" } as const;
export type DateFormat = (typeof DateFormat)[keyof typeof DateFormat];

/** How each date format is written, for labels, hints and empty date fields. */
export const DATE_PATTERN: Record<DateFormat, string> = {
  [DateFormat.DMY]: "DD/MM/YYYY",
  [DateFormat.MDY]: "MM/DD/YYYY",
  [DateFormat.YMD]: "YYYY-MM-DD",
};

/**
 * Number and currency formats (separators, grouping, symbol placement). The app's language stays
 * English whichever is chosen.
 */
export const SUPPORTED_LOCALES = [
  "en-IN",
  "en-US",
  "en-GB",
  "en-AU",
  "en-CA",
  "en-NZ",
  "en-IE",
  "en-SG",
  "en-ZA",
  "de-DE",
  "fr-FR",
  "es-ES",
  "it-IT",
  "nl-NL",
] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

/**
 * Account currencies: ISO 4217 codes with two minor units, as money is stored (Decimal(12,2)).
 * Zero- and three-decimal currencies (JPY, KWD) need their own rounding rules first.
 */
export const SUPPORTED_CURRENCIES = [
  "INR",
  "USD",
  "EUR",
  "GBP",
  "AUD",
  "CAD",
  "NZD",
  "SGD",
  "AED",
  "SAR",
  "QAR",
  "ZAR",
  "CHF",
  "SEK",
  "NOK",
  "DKK",
  "HKD",
  "MYR",
  "THB",
  "LKR",
  "NPR",
  "BDT",
] as const;
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

export interface RegionalPreferences {
  locale: SupportedLocale;
  currency: SupportedCurrency;
  distanceUnit: DistanceUnit;
  volumeUnit: VolumeUnit;
  efficiencyUnit: EfficiencyUnit;
  dateFormat: DateFormat;
  /** An IANA time zone, e.g. "Asia/Kolkata". */
  timeZone: string;
}

/** India: every account until it chooses otherwise, and the app's behaviour before these existed. */
export const DEFAULT_REGIONAL: RegionalPreferences = {
  locale: "en-IN",
  currency: "INR",
  distanceUnit: DistanceUnit.KM,
  volumeUnit: VolumeUnit.L,
  efficiencyUnit: EfficiencyUnit.KM_PER_L,
  dateFormat: DateFormat.DMY,
  timeZone: "Asia/Kolkata",
};

/**
 * An IANA zone name the runtime knows ("Asia/Kolkata", "America/New_York", "UTC"), kept as spelt:
 * ICU would rename it ("Asia/Calcutta"). Offsets such as "+05:30" aren't zones: no daylight saving.
 */
export function isTimeZone(value: string): boolean {
  if (value !== "UTC" && !/^[A-Z][A-Za-z]*(?:\/[A-Z][A-Za-z0-9_+-]*)+$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const regionalPreferencesSchema = z.object({
  locale: z.enum(SUPPORTED_LOCALES, { error: "Choose a format from the list" }),
  currency: z.enum(SUPPORTED_CURRENCIES, { error: "Choose a currency from the list" }),
  distanceUnit: z.enum(DistanceUnit, { error: "Choose kilometres or miles" }),
  volumeUnit: z.enum(VolumeUnit, { error: "Choose litres, US gallons or imperial gallons" }),
  efficiencyUnit: z.enum(EfficiencyUnit, { error: "Choose a fuel economy unit" }),
  dateFormat: z.enum(DateFormat, { error: "Choose a date format" }),
  timeZone: z
    .string({ error: "Choose a time zone" })
    .trim()
    .refine(isTimeZone, "Choose a time zone from the list"),
});
