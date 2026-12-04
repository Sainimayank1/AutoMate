import {
  createRegionalFormatter,
  DEFAULT_REGIONAL,
  type RegionalFormatter,
  type RegionalPreferences,
  todayIn,
} from "@automate/shared";

import type { Prisma } from "@/generated/prisma/client";

/**
 * Text the API writes (notifications, insights, messages) in one account's formats, through the
 * shared formatter. Get it with `RegionalService.text(userId)`; tests use `INDIA_TEXT`.
 */
export interface TextFormat {
  readonly regional: RegionalPreferences;
  readonly formatter: RegionalFormatter;
  /** "18 Aug 2026" for "2026-08-18" or a date-only column. */
  day: (date: string | Date) => string;
  /** "18/08/2026" (in the account's date order) for "2026-08-18" or a date-only column. */
  numericDay: (date: string | Date) => string;
  /** "Aug" for "2026-08". */
  monthName: (month: string) => string;
  /** "1,00,000" */
  count: (value: number) => string;
  /** A stored km value in the account's unit: "1,00,000 km", "62,137.1 mi". */
  distance: (km: number | string) => string;
  /** "km" or "mile", for prose ("per mile"). */
  distanceName: string;
  /** "₹10,718.21", formatted from the decimal string, never through a float. */
  money: (value: Prisma.Decimal | string) => string;
  /** "₹6.50": a stored cost per km as the cost of one km or mile. */
  perDistance: (costPerKm: Prisma.Decimal | string) => string;
  /** "27/11/2026, 9:30 AM" in the account's time zone. */
  dateTime: (instant: Date) => string;
  /** "18 Aug 2026": the day an instant falls on in the account's time zone. */
  dayOf: (instant: Date) => string;
}

/** "2026-08-18" from a date-only column (stored at UTC midnight). */
const isoDay = (date: string | Date) =>
  typeof date === "string" ? date : date.toISOString().slice(0, 10);
const decimal = (value: Prisma.Decimal | string) =>
  typeof value === "string" ? value : value.toFixed();

const formats = new Map<string, TextFormat>();

export function textFormat(regional: RegionalPreferences): TextFormat {
  const key = JSON.stringify(regional);
  let text = formats.get(key);
  if (!text) {
    const formatter = createRegionalFormatter(regional);
    text = {
      regional,
      formatter,
      day: (date) => formatter.day(isoDay(date)),
      numericDay: (date) => formatter.date(isoDay(date)),
      monthName: (month) => formatter.monthName(month),
      count: (value) => formatter.number(value),
      distance: (km) => formatter.distance(km),
      distanceName: formatter.distanceLabel === "mi" ? "mile" : "km",
      money: (value) => formatter.currency(typeof value === "string" ? value : value.toFixed(2)),
      perDistance: (costPerKm) => formatter.costPerDistance(decimal(costPerKm)),
      dateTime: (instant) => formatter.dateTime(instant),
      dayOf: (instant) => formatter.day(todayIn(regional.timeZone, instant)),
    };
    formats.set(key, text);
  }
  return text;
}

/** India's formats: accounts that never changed them, and tests. */
export const INDIA_TEXT = textFormat(DEFAULT_REGIONAL);
