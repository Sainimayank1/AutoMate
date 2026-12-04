import {
  DateFormat,
  DistanceUnit,
  EfficiencyUnit,
  type RegionalPreferences,
  VolumeUnit,
} from "./regional.schema.js";
import {
  distanceFromKm,
  efficiencyFromKmPerLitre,
  exactMulDiv,
  type NumericValue,
  perDistanceFromPerKm,
  perUnitFromKm,
  priceFromPerLitre,
  volumeFromLitres,
} from "./regional-units.js";

/**
 * The one place values become text, for the web and for text the API writes (notifications,
 * insights, emails). Built per account from its regional preferences; India's gives the formats
 * the app has always shown (₹1,25,000.00, 12,500 km, 27/11/2026).
 */

export type DateValue = Date | string | number;

export const EMPTY_VALUE = "—";

export const DISTANCE_LABEL: Record<DistanceUnit, string> = { KM: "km", MI: "mi" };
export const VOLUME_LABEL: Record<VolumeUnit, string> = {
  L: "L",
  US_GAL: "US gal",
  IMP_GAL: "imp gal",
};
export const EFFICIENCY_LABEL: Record<EfficiencyUnit, string> = {
  KM_PER_L: "km/L",
  MPG_US: "MPG (US)",
  MPG_UK: "MPG (UK)",
  L_PER_100KM: "L/100 km",
};

/** Short English months: the app's language stays English whatever the locale. */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real "YYYY-MM-DD" day split into its parts, or null (2026-02-30 isn't one). */
function calendarDay(value: string) {
  const parts = DATE_ONLY.exec(value);
  if (!parts) return null;
  const real = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(real.getTime()) && real.toISOString().startsWith(value) ? parts : null;
}

export interface NumberSeparators {
  group: string;
  decimal: string;
  /** How digits group: 12,34,567 (lakh) or 1,234,567. */
  groupStyle: "lakh" | "thousand";
}

export interface RegionalFormatter {
  readonly regional: RegionalPreferences;
  readonly separators: NumberSeparators;
  /** "₹", "$", "€": the account's currency as amounts show it. */
  readonly currencySymbol: string;
  /** The symbol follows the number (1.234,50 €), so money inputs put it after. */
  readonly currencyAfter: boolean;
  /** ₹1,25,000.00 */
  currency(value: NumericValue | null | undefined): string;
  /** ₹45K, ₹1.2L: chart axes and tight chips only. */
  currencyCompact(value: NumericValue | null | undefined): string;
  /** 12,50,000 */
  number(
    value: NumericValue | null | undefined,
    digits?: { minFractionDigits?: number; maxFractionDigits?: number },
  ): string;
  /** "km" or "mi". */
  readonly distanceLabel: string;
  /** "L", "US gal" or "imp gal" for litres; kg and kWh as they are. */
  volumeLabel(fuelUnit?: string): string;
  /** "km/L", "MPG (US)", "L/100 km"; "km/kg", "mi/kWh", "kWh/100 mi" for other fuels. */
  efficiencyLabel(fuelUnit?: string): string;
  /** Economy reads as fuel per distance (L/100 km): lower is better. */
  readonly consumption: boolean;
  /** A stored km value in the account's unit as a plain decimal string, for charts; null if invalid. */
  distanceValue(km: NumericValue | null | undefined, places?: number): string | null;
  /** Stored km per fuel unit in the account's economy unit as a plain decimal string. */
  efficiencyValue(
    kmPerUnit: NumericValue | null | undefined,
    fuelUnit?: string,
    places?: number,
  ): string | null;
  /** ₹6.50: money per km as money per the account's distance unit. */
  costPerDistance(costPerKm: NumericValue | null | undefined): string;
  /** ₹104.32: a price per litre as a price per the account's volume unit (kg, kWh as they are). */
  pricePerVolume(pricePerUnit: NumericValue | null | undefined, fuelUnit?: string): string;
  /** A stored km value: 12,500 km, or 7,767.1 mi. */
  distance(km: NumericValue | null | undefined, digits?: { maxFractionDigits?: number }): string;
  /** A stored quantity in its fuel's unit: litres follow the account (35.42 L, 9.36 US gal); kg and kWh don't. */
  volume(quantity: NumericValue | null | undefined, fuelUnit?: string): string;
  /** Stored km per fuel unit: 15.5 km/L, 36.5 MPG (US), 6.5 L/100 km, 25.0 km/kg. */
  efficiency(kmPerUnit: NumericValue | null | undefined, fuelUnit?: string): string;
  /** 27/11/2026: a "YYYY-MM-DD" day as it is, an instant as its day in the account's zone. */
  date(value: DateValue | null | undefined): string;
  /** 27/11/2026, 9:30 AM in the account's zone. */
  dateTime(value: DateValue | null | undefined): string;
  /** "18 Aug 2026" for "2026-08-18". */
  day(isoDate: string): string;
  /** "Aug" for "2026-08". */
  monthName(month: string): string;
}

function isFinite(value: NumericValue | null | undefined): value is NumericValue {
  if (value === null || value === undefined || value === "") return false;
  return Number.isFinite(typeof value === "number" ? value : Number(value));
}

const withUnit = (text: string | null, unit: string) =>
  text === null ? EMPTY_VALUE : `${text} ${unit}`;

function separatorsOf(locale: string): NumberSeparators {
  const parts = new Intl.NumberFormat(locale).formatToParts(1234567.5);
  const groups = parts.filter((part) => part.type === "integer").map((part) => part.value.length);
  return {
    group: parts.find((part) => part.type === "group")?.value ?? ",",
    decimal: parts.find((part) => part.type === "decimal")?.value ?? ".",
    groupStyle: groups.join() === "2,2,3" ? "lakh" : "thousand",
  };
}

function toInstant(value: DateValue): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function createRegionalFormatter(regional: RegionalPreferences): RegionalFormatter {
  const { locale, currency, distanceUnit, volumeUnit, efficiencyUnit, dateFormat, timeZone } =
    regional;
  const money = new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const compactMoney = new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 1,
  });
  const numbers = new Map<string, Intl.NumberFormat>();
  const numberFormat = (min: number, max: number) => {
    const key = `${min}-${max}`;
    let format = numbers.get(key);
    if (!format) {
      format = new Intl.NumberFormat(locale, {
        minimumFractionDigits: min,
        maximumFractionDigits: max,
      });
      numbers.set(key, format);
    }
    return format;
  };
  // Intl formats decimal strings exactly, so money and fuel never pass through a float.
  const formatWith = (format: Intl.NumberFormat, value: NumericValue | null | undefined) =>
    isFinite(value) ? format.format(value as number | Intl.StringNumericLiteral) : null;

  const instantParts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  const partsOf = (date: Date) => {
    const parts = Object.fromEntries(
      instantParts.formatToParts(date).map((part) => [part.type, part.value]),
    );
    return parts as Record<"year" | "month" | "day" | "hour" | "minute" | "dayPeriod", string>;
  };
  const numericDate = (year: string, month: string, day: string) =>
    dateFormat === DateFormat.MDY
      ? `${month}/${day}/${year}`
      : dateFormat === DateFormat.YMD
        ? `${year}-${month}-${day}`
        : `${day}/${month}/${year}`;

  const distanceLabel = DISTANCE_LABEL[distanceUnit];
  const consumption = efficiencyUnit === EfficiencyUnit.L_PER_100KM;
  const volumeLabel = (fuelUnit = "L") => (fuelUnit === "L" ? VOLUME_LABEL[volumeUnit] : fuelUnit);
  const efficiencyLabel = (fuelUnit = "L") =>
    fuelUnit === "L"
      ? EFFICIENCY_LABEL[efficiencyUnit]
      : consumption
        ? `${fuelUnit}/100 ${distanceLabel}`
        : `${distanceLabel}/${fuelUnit}`;
  const efficiencyValue = (
    kmPerUnit: NumericValue | null | undefined,
    fuelUnit = "L",
    places = 1,
  ): string | null => {
    if (!isFinite(kmPerUnit)) return null;
    if (fuelUnit === "L") {
      return efficiencyUnit === EfficiencyUnit.KM_PER_L
        ? exactMulDiv(kmPerUnit, 1, 1, places)
        : efficiencyFromKmPerLitre(kmPerUnit, efficiencyUnit, places);
    }
    return !consumption && distanceUnit === DistanceUnit.KM
      ? exactMulDiv(kmPerUnit, 1, 1, places)
      : perUnitFromKm(kmPerUnit, distanceUnit, consumption, places);
  };

  const moneyParts = money.formatToParts(1);
  const symbolAt = moneyParts.findIndex((part) => part.type === "currency");

  return {
    regional,
    separators: separatorsOf(locale),
    currencySymbol: moneyParts[symbolAt]?.value ?? currency,
    currencyAfter: symbolAt > moneyParts.findIndex((part) => part.type === "integer"),
    currency: (value) => formatWith(money, value) ?? EMPTY_VALUE,
    currencyCompact: (value) => formatWith(compactMoney, value) ?? EMPTY_VALUE,
    number: (value, { minFractionDigits = 0, maxFractionDigits = 2 } = {}) =>
      formatWith(numberFormat(minFractionDigits, maxFractionDigits), value) ?? EMPTY_VALUE,
    distance(km, { maxFractionDigits = 1 } = {}) {
      if (!isFinite(km)) return EMPTY_VALUE;
      const value =
        distanceUnit === DistanceUnit.KM ? km : distanceFromKm(km, distanceUnit, maxFractionDigits);
      return withUnit(
        formatWith(numberFormat(0, maxFractionDigits), value),
        DISTANCE_LABEL[distanceUnit],
      );
    },
    volume(quantity, fuelUnit = "L") {
      if (!isFinite(quantity)) return EMPTY_VALUE;
      if (fuelUnit !== "L" || volumeUnit === VolumeUnit.L) {
        return withUnit(formatWith(numberFormat(0, 2), quantity), fuelUnit);
      }
      const value = volumeFromLitres(quantity, volumeUnit, 2);
      return withUnit(formatWith(numberFormat(0, 2), value), VOLUME_LABEL[volumeUnit]);
    },
    efficiency(kmPerUnit, fuelUnit = "L") {
      return withUnit(
        formatWith(numberFormat(1, 1), efficiencyValue(kmPerUnit, fuelUnit, 1)),
        efficiencyLabel(fuelUnit),
      );
    },
    distanceLabel,
    volumeLabel,
    efficiencyLabel,
    consumption,
    distanceValue: (km, places = 1) =>
      isFinite(km) ? distanceFromKm(km, distanceUnit, places) : null,
    efficiencyValue,
    costPerDistance: (costPerKm) =>
      formatWith(
        money,
        isFinite(costPerKm) ? perDistanceFromPerKm(costPerKm, distanceUnit, 2) : null,
      ) ?? EMPTY_VALUE,
    pricePerVolume: (price, fuelUnit = "L") =>
      formatWith(
        money,
        isFinite(price) && fuelUnit === "L" ? priceFromPerLitre(price, volumeUnit, 2) : price,
      ) ?? EMPTY_VALUE,
    date(value) {
      if (value === null || value === undefined || value === "") return EMPTY_VALUE;
      if (typeof value === "string" && DATE_ONLY.test(value)) {
        const calendar = calendarDay(value);
        return calendar ? numericDate(calendar[1]!, calendar[2]!, calendar[3]!) : EMPTY_VALUE;
      }
      const instant = toInstant(value);
      if (!instant) return EMPTY_VALUE;
      const parts = partsOf(instant);
      return numericDate(parts.year, parts.month, parts.day);
    },
    dateTime(value) {
      if (value === null || value === undefined || value === "") return EMPTY_VALUE;
      const instant = toInstant(value);
      if (!instant) return EMPTY_VALUE;
      const parts = partsOf(instant);
      return `${numericDate(parts.year, parts.month, parts.day)}, ${parts.hour}:${parts.minute} ${parts.dayPeriod}`;
    },
    day(isoDate) {
      const calendar = calendarDay(isoDate);
      if (!calendar) return EMPTY_VALUE;
      return `${Number(calendar[3])} ${MONTHS[Number(calendar[2]) - 1]} ${calendar[1]}`;
    },
    monthName: (month) => MONTHS[Number(month.slice(5, 7)) - 1] ?? EMPTY_VALUE,
  };
}
