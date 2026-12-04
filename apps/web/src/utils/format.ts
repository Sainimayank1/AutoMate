import {
  createRegionalFormatter,
  type DateValue,
  EMPTY_VALUE,
  type NumericValue,
  type RegionalFormatter,
} from "@automate/shared";
import { format } from "date-fns";

import { useRegionalStore } from "@/stores/regional-store";

export { EMPTY_VALUE };

/**
 * Display formatting follows the account's regional preferences (India until changed): the shared
 * formatter, rebuilt when `PreferenceSync` stores new preferences. Change formats there, not here
 * or in components.
 */
let formatter: RegionalFormatter | undefined;
function active(): RegionalFormatter {
  const { regional } = useRegionalStore.getState();
  if (formatter?.regional !== regional) formatter = createRegionalFormatter(regional);
  return formatter;
}

/** The account's digit grouping and decimal mark, for number inputs. */
export const numberSeparators = () => active().separators;

/** ₹1,25,000.00 */
export function formatCurrency(value: NumericValue | null | undefined): string {
  return active().currency(value);
}

/** ₹45K, ₹1.2L, ₹1.1Cr: chart axes and tight chips only, never tables or details. */
export function formatCurrencyCompact(value: NumericValue | null | undefined): string {
  return active().currencyCompact(value);
}

/** 1,25,000 (Indian digit grouping) */
export function formatNumber(
  value: NumericValue | null | undefined,
  digits?: { minFractionDigits?: number; maxFractionDigits?: number },
): string {
  return active().number(value, digits);
}

/** A stored km value: 12,500 km (or miles). */
export function formatDistance(km: NumericValue | null | undefined): string {
  return active().distance(km);
}

/** 35.42 L (or kg for CNG, kWh for electric; litres follow the account's volume unit) */
export function formatVolume(quantity: NumericValue | null | undefined, unit = "L"): string {
  return active().volume(quantity, unit);
}

/**
 * 15.5 km/L (or km/kg, km/kWh), from a stored km-per-unit value in the account's economy unit.
 * shortcut: takes the "km/<fuel unit>" label callers already have; pass the fuel unit once Fuel
 * shows the account's units (regional preferences phase 4).
 */
export function formatEfficiency(value: NumericValue | null | undefined, unit = "km/L"): string {
  return active().efficiency(value, unit.replace(/^km\//, ""));
}

/** 27/11/2026: a "YYYY-MM-DD" day as it is, an instant as its day in the account's time zone */
export function formatDate(value: DateValue | null | undefined): string {
  return active().date(value);
}

/** 27/11/2026, 9:30 AM in the account's time zone */
export function formatDateTime(value: DateValue | null | undefined): string {
  return active().dateTime(value);
}

/**
 * A period in prose: "1–27 Oct", "28 Feb – 27 Mar", "1 Dec 2025 – 27 Jan 2026". The year shows
 * when the ends are in different years or not this year. `from` and `to` are "YYYY-MM-DD".
 */
export function formatDateRange(
  { from, to }: { from: string; to: string },
  now: Date = new Date(),
): string {
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  const sameYear = start.getFullYear() === end.getFullYear();
  const year = !sameYear || end.getFullYear() !== now.getFullYear() ? " yyyy" : "";
  if (from === to) return format(end, `d MMM${year}`);
  if (sameYear && start.getMonth() === end.getMonth()) {
    return `${format(start, "d")}–${format(end, `d MMM${year}`)}`;
  }
  return `${format(start, sameYear ? "d MMM" : "d MMM yyyy")} – ${format(end, `d MMM${year}`)}`;
}

const STANDARD_PLATE = /^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{1,4})$/;
const BHARAT_PLATE = /^(\d{2})(BH)(\d{4})([A-Z]{1,2})$/;

/** HR26EV4821 → HR-26-EV-4821, 22BH1234AA → 22-BH-1234-AA (Stitch plate style). Unknown formats pass through. */
export function formatRegistration(value: string | null | undefined): string {
  if (!value) return EMPTY_VALUE;
  const plate = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const parts = STANDARD_PLATE.exec(plate) ?? BHARAT_PLATE.exec(plate);
  return parts ? parts.slice(1).filter(Boolean).join("-") : plate;
}

/** "512 B", "284 KB", "2.4 MB" (1024-based, like file managers). */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
