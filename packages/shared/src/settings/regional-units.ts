import { DistanceUnit, EfficiencyUnit, VolumeUnit } from "./regional.schema.js";

/**
 * Unit conversions between what's stored (km, litres, km per litre, price per litre) and what the
 * account chose. Exact decimal maths on strings (BigInt, never floats), rounded once to `places`,
 * half away from zero like `Intl`. Each returns null for a value that isn't a number.
 */

/** Exact by definition (international mile, US liquid and imperial gallons). */
export const KM_PER_MILE = "1.609344";
export const LITRES_PER_US_GALLON = "3.785411784";
export const LITRES_PER_IMPERIAL_GALLON = "4.54609";

/** A number or decimal string, as the API sends money, fuel and distances. */
export type NumericValue = number | string;

const PLAIN = /^(-?)(\d+)(?:\.(\d+))?$/;

/** "12.5" → 125n at scale 1. Numbers go through their shortest exact text. */
function scaled(value: NumericValue): { n: bigint; scale: number } | null {
  if (typeof value === "number" && !Number.isFinite(value)) return null;
  let text = typeof value === "number" ? String(value) : value.trim();
  if (/e/i.test(text)) text = Number(text).toFixed(20);
  const parts = PLAIN.exec(text);
  if (!parts) return null;
  const fraction = parts[3] ?? "";
  return { n: BigInt(`${parts[1]}${parts[2]}${fraction}`), scale: fraction.length };
}

const pow10 = (exponent: number) => 10n ** BigInt(exponent);

function divideRounded(n: bigint, d: bigint): bigint {
  const quotient = n / d;
  const remainder = n % d;
  const abs = (x: bigint) => (x < 0n ? -x : x);
  if (abs(remainder) * 2n < abs(d)) return quotient;
  return quotient + (n < 0n !== d < 0n ? -1n : 1n);
}

function decimal(n: bigint, places: number): string {
  const digits = (n < 0n ? -n : n).toString().padStart(places + 1, "0");
  const text = places ? `${digits.slice(0, -places)}.${digits.slice(-places)}` : digits;
  return n < 0n && /[1-9]/.test(text) ? `-${text}` : text;
}

/** a × b ÷ c to `places` decimals, exactly; null when one isn't a number or c is 0. */
export function exactMulDiv(
  a: NumericValue,
  b: NumericValue,
  c: NumericValue,
  places: number,
): string | null {
  const [x, y, z] = [scaled(a), scaled(b), scaled(c)];
  if (!x || !y || !z || z.n === 0n) return null;
  return decimal(
    divideRounded(x.n * y.n * pow10(z.scale + places), z.n * pow10(x.scale + y.scale)),
    places,
  );
}

const litresPer = (unit: VolumeUnit) =>
  unit === VolumeUnit.US_GAL
    ? LITRES_PER_US_GALLON
    : unit === VolumeUnit.IMP_GAL
      ? LITRES_PER_IMPERIAL_GALLON
      : "1";
const kmPer = (unit: DistanceUnit) => (unit === DistanceUnit.MI ? KM_PER_MILE : "1");

export const distanceFromKm = (km: NumericValue, unit: DistanceUnit, places: number) =>
  exactMulDiv(km, 1, kmPer(unit), places);
export const distanceToKm = (value: NumericValue, unit: DistanceUnit, places: number) =>
  exactMulDiv(value, kmPer(unit), 1, places);

export const volumeFromLitres = (litres: NumericValue, unit: VolumeUnit, places: number) =>
  exactMulDiv(litres, 1, litresPer(unit), places);
export const volumeToLitres = (value: NumericValue, unit: VolumeUnit, places: number) =>
  exactMulDiv(value, litresPer(unit), 1, places);

/** A gallon costs as much as the litres in it. */
export const priceFromPerLitre = (price: NumericValue, unit: VolumeUnit, places: number) =>
  exactMulDiv(price, litresPer(unit), 1, places);
export const priceToPerLitre = (price: NumericValue, unit: VolumeUnit, places: number) =>
  exactMulDiv(price, 1, litresPer(unit), places);

const isPositive = (value: NumericValue) => {
  const parsed = scaled(value);
  return !!parsed && parsed.n > 0n;
};

/** km per litre in the chosen unit; null unless positive (nothing driven has no L/100 km). */
export function efficiencyFromKmPerLitre(
  kmPerLitre: NumericValue,
  unit: EfficiencyUnit,
  places: number,
): string | null {
  if (!isPositive(kmPerLitre)) return null;
  switch (unit) {
    case EfficiencyUnit.MPG_US:
      return exactMulDiv(kmPerLitre, LITRES_PER_US_GALLON, KM_PER_MILE, places);
    case EfficiencyUnit.MPG_UK:
      return exactMulDiv(kmPerLitre, LITRES_PER_IMPERIAL_GALLON, KM_PER_MILE, places);
    case EfficiencyUnit.L_PER_100KM:
      return exactMulDiv(100, 1, kmPerLitre, places);
    default:
      return exactMulDiv(kmPerLitre, 1, 1, places);
  }
}

/** The chosen unit back to km per litre; null unless positive. */
export function efficiencyToKmPerLitre(
  value: NumericValue,
  unit: EfficiencyUnit,
  places: number,
): string | null {
  if (!isPositive(value)) return null;
  switch (unit) {
    case EfficiencyUnit.MPG_US:
      return exactMulDiv(value, KM_PER_MILE, LITRES_PER_US_GALLON, places);
    case EfficiencyUnit.MPG_UK:
      return exactMulDiv(value, KM_PER_MILE, LITRES_PER_IMPERIAL_GALLON, places);
    case EfficiencyUnit.L_PER_100KM:
      return exactMulDiv(100, 1, value, places);
    default:
      return exactMulDiv(value, 1, 1, places);
  }
}

/** Money per km as money per chosen distance unit (a mile costs 1.609344 km). */
export const perDistanceFromPerKm = (perKm: NumericValue, unit: DistanceUnit, places: number) =>
  exactMulDiv(perKm, kmPer(unit), 1, places);

/** For kg and kWh: distance per unit in the chosen distance unit, or units per 100 of it. */
export function perUnitFromKm(
  kmPerUnit: NumericValue,
  distance: DistanceUnit,
  consumption: boolean,
  places: number,
): string | null {
  if (!isPositive(kmPerUnit)) return null;
  return consumption
    ? exactMulDiv(100, kmPer(distance), kmPerUnit, places)
    : exactMulDiv(kmPerUnit, 1, kmPer(distance), places);
}

/** `perUnitFromKm` back to km per unit; null unless positive. */
export function perUnitToKm(
  value: NumericValue,
  distance: DistanceUnit,
  consumption: boolean,
  places: number,
): string | null {
  if (!isPositive(value)) return null;
  return consumption
    ? exactMulDiv(100, kmPer(distance), value, places)
    : exactMulDiv(value, kmPer(distance), 1, places);
}
