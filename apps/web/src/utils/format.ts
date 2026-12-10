import {
  createRegionalFormatter,
  DATE_PATTERN,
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

/** "₹", "$", "€": the account's currency as amounts show it. */
export const currencySymbol = () => active().currencySymbol;

/** The account's currency code ("INR"), for CSV headers: every amount is in it. */
export const currencyCode = () => active().regional.currency;

/** The symbol follows the number (1.234,50 € in de-DE): money inputs put it after. */
export const currencyAfter = () => active().currencyAfter;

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

/** The fuel unit ("L", "kg", "kWh"), also from the API's "km/L" labels. */
const fuelUnitOf = (unit: string) => unit.replace(/^km\//, "");

/** 15.5 km/L, 36.5 MPG (US) or 6.5 L/100 km (km/kg, mi/kWh…): stored km per fuel unit. */
export function formatEfficiency(value: NumericValue | null | undefined, unit = "L"): string {
  return active().efficiency(value, fuelUnitOf(unit));
}

/** "km" or "mi" */
export const distanceLabel = () => active().distanceLabel;

/** "km" or "mile", for prose: "cost per mile", "a mile". */
export const distanceName = (plural = false) =>
  active().distanceLabel === "mi" ? (plural ? "miles" : "mile") : "km";

/** "L", "US gal" or "imp gal" for litres; kg and kWh as they are */
export const volumeLabel = (unit = "L") => active().volumeLabel(fuelUnitOf(unit));

/** "km/L", "MPG (US)", "L/100 km"; "km/kg", "mi/kWh" for other fuels */
export const efficiencyLabel = (unit = "L") => active().efficiencyLabel(fuelUnitOf(unit));

/** Economy reads as fuel per distance (L/100 km), where lower is better. */
export const efficiencyIsConsumption = () => active().consumption;

const toNumber = (value: string | null) => (value === null ? null : Number(value));

/** Chart values: a stored km value as a number in the account's distance unit. */
export const distanceValue = (km: NumericValue | null | undefined, places = 1) =>
  toNumber(active().distanceValue(km, places));

/** Chart values: stored km per fuel unit as a number in the account's economy unit. */
export const efficiencyValue = (value: NumericValue | null | undefined, unit = "L") =>
  toNumber(active().efficiencyValue(value, fuelUnitOf(unit), 2));

/** ₹6.50: what one km (or mile) costs, from a stored cost per km. */
export function formatCostPerDistance(costPerKm: NumericValue | null | undefined): string {
  return active().costPerDistance(costPerKm);
}

/** ₹104.32: a stored price per litre as the price of the account's volume unit (kg, kWh as is). */
export function formatPricePerVolume(price: NumericValue | null | undefined, unit = "L"): string {
  return active().pricePerVolume(price, fuelUnitOf(unit));
}

/** "DD/MM/YYYY": how the account writes dates, for empty date fields. */
export const datePattern = () => DATE_PATTERN[active().regional.dateFormat];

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
/** "Aarav Sharma" → "AS": an avatar without a photo. */
export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
