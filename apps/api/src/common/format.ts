import { createRegionalFormatter, DEFAULT_REGIONAL } from "@automate/shared";

import type { Prisma } from "@/generated/prisma/client";

/**
 * Text the API writes (notifications, insights, messages), through the shared formatter.
 * shortcut: India's formats for every account; switch each module to the account's regional
 * preferences as it adopts them (regional preferences phases 4–7).
 */
const india = createRegionalFormatter(DEFAULT_REGIONAL);

/** "2026-08-18" from a date-only column (stored at UTC midnight). */
const isoDay = (date: string | Date) =>
  typeof date === "string" ? date : date.toISOString().slice(0, 10);

/** "18 Aug 2026" for "2026-08-18" or a date-only column. */
export const day = (date: string | Date) => india.day(isoDay(date));

/** "18/08/2026" for "2026-08-18" or a date-only column. */
export const numericDay = (date: string | Date) => india.date(isoDay(date));

/** "Aug" for "2026-08". */
export const monthName = (month: string) => india.monthName(month);

/** "1,00,000" */
export const count = (value: number) => india.number(value);

/** "1,00,000 km" */
export const km = (value: number) => india.distance(value);

/** "₹10,718.21", formatted from the decimal string, never through a float. */
export const rupees = (value: Prisma.Decimal | string) =>
  india.currency(typeof value === "string" ? value : value.toFixed(2));
