import {
  distanceFromKm,
  distanceToKm,
  DistanceUnit,
  efficiencyFromKmPerLitre,
  efficiencyToKmPerLitre,
  EfficiencyUnit,
  exactMulDiv,
  perUnitFromKm,
  perUnitToKm,
  priceFromPerLitre,
  priceToPerLitre,
  type RegionalPreferences,
  volumeFromLitres,
  volumeToLitres,
  VolumeUnit,
} from "@automate/shared";

/**
 * Between a stored value (km, litres, per litre, km per litre) and what the account types:
 * `show` to `decimals` of its unit, `store` back to the decimals the API keeps. Null when the
 * account uses the stored unit. Each returns null for what isn't a number.
 */
export type Conversion = {
  show: (stored: string) => string | null;
  store: (shown: string) => string | null;
};

export function distanceConversion(
  { distanceUnit }: RegionalPreferences,
  decimals: number,
  storedDecimals: number,
): Conversion | null {
  if (distanceUnit === DistanceUnit.KM) return null;
  return {
    show: (km) => distanceFromKm(km, distanceUnit, decimals),
    store: (shown) => distanceToKm(shown, distanceUnit, storedDecimals),
  };
}

/** Litres only: kg and kWh are typed as they are. */
export function volumeConversion(
  { volumeUnit }: RegionalPreferences,
  fuelUnit: string,
  decimals: number,
  storedDecimals: number,
): Conversion | null {
  if (fuelUnit !== "L" || volumeUnit === VolumeUnit.L) return null;
  return {
    show: (litres) => volumeFromLitres(litres, volumeUnit, decimals),
    store: (shown) => volumeToLitres(shown, volumeUnit, storedDecimals),
  };
}

/** A price per litre, typed per gallon; kg and kWh as they are. */
export function priceConversion(
  { volumeUnit }: RegionalPreferences,
  fuelUnit: string,
  decimals: number,
  storedDecimals: number,
): Conversion | null {
  if (fuelUnit !== "L" || volumeUnit === VolumeUnit.L) return null;
  return {
    show: (perLitre) => priceFromPerLitre(perLitre, volumeUnit, decimals),
    store: (shown) => priceToPerLitre(shown, volumeUnit, storedDecimals),
  };
}

/** km per litre as MPG or L/100 km; km per kg or kWh as miles per unit or units per 100. */
export function efficiencyConversion(
  { distanceUnit, efficiencyUnit }: RegionalPreferences,
  fuelUnit: string,
  decimals: number,
  storedDecimals: number,
): Conversion | null {
  if (fuelUnit === "L") {
    if (efficiencyUnit === EfficiencyUnit.KM_PER_L) return null;
    return {
      show: (kmPerLitre) => efficiencyFromKmPerLitre(kmPerLitre, efficiencyUnit, decimals),
      store: (shown) => efficiencyToKmPerLitre(shown, efficiencyUnit, storedDecimals),
    };
  }
  const consumption = efficiencyUnit === EfficiencyUnit.L_PER_100KM;
  if (!consumption && distanceUnit === DistanceUnit.KM) return null;
  return {
    show: (kmPerUnit) => perUnitFromKm(kmPerUnit, distanceUnit, consumption, decimals),
    store: (shown) => perUnitToKm(shown, distanceUnit, consumption, storedDecimals),
  };
}

/** "10.000" → "10", "12.50" → "12.5": how a number input shows it. */
export const trimZeros = (text: string | null) =>
  text?.includes(".") ? text.replace(/\.?0+$/, "") : (text ?? "");

/**
 * A stored value as if typed: rounded to `decimals` of the account's unit, then stored back.
 * Pre-filling a field this way saves what it shows.
 */
export function asTyped(value: string, conversion: Conversion | null, decimals: number): string {
  if (!conversion) return exactMulDiv(value, 1, 1, decimals) ?? "";
  const shown = conversion.show(value);
  return shown === null ? "" : trimZeros(conversion.store(shown));
}
