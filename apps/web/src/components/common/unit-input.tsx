import { useState } from "react";

import { NumberInput, type NumberInputProps } from "@/components/common/number-input";
import { useRegionalStore } from "@/stores/regional-store";
import {
  currencyAfter,
  currencySymbol,
  distanceLabel,
  efficiencyLabel,
  volumeLabel,
} from "@/utils/format";
import {
  type Conversion,
  distanceConversion,
  efficiencyConversion,
  priceConversion,
  trimZeros,
  volumeConversion,
} from "@/utils/unit-conversion";

/**
 * The form keeps the stored value (km, litres, per litre, km/L); the field shows and takes the
 * account's unit. Its own text is the source while typing, so a value is converted back only
 * when typed: an untouched field never drifts by rounding there and back.
 */
function ConvertedInput({
  value,
  onChange,
  conversion,
  ...props
}: NumberInputProps & { conversion: Conversion }) {
  const shown = (stored: string) => (stored ? trimZeros(conversion.show(stored)) : "");
  const [text, setText] = useState(() => shown(value));
  const [stored, setStored] = useState(value);
  if (value !== stored) {
    // Set from outside (a reset, a scan, a computed value): show it converted.
    setStored(value);
    setText(shown(value));
  }
  return (
    <NumberInput
      {...props}
      value={text}
      onChange={(typed) => {
        const next = typed ? (conversion.store(typed.replace(/\.$/, "")) ?? "") : "";
        setText(typed);
        setStored(next);
        onChange(next);
      }}
    />
  );
}

function UnitInput({ conversion, ...props }: NumberInputProps & { conversion: Conversion | null }) {
  return conversion ? (
    <ConvertedInput {...props} conversion={conversion} />
  ) : (
    <NumberInput {...props} />
  );
}

type UnitInputProps = Omit<NumberInputProps, "suffix" | "decimals"> & {
  /** Decimals typed, in the account's unit. */
  decimals?: number;
  /** Decimals the stored value keeps (as the API takes it). */
  storedDecimals?: number;
};

const useRegional = () => useRegionalStore((state) => state.regional);

/** A distance stored in km (odometer, trip, interval), typed in km or miles. */
export function DistanceInput({
  decimals = 0,
  storedDecimals = decimals,
  ...props
}: UnitInputProps) {
  const conversion = distanceConversion(useRegional(), decimals, storedDecimals);
  return (
    <UnitInput {...props} decimals={decimals} suffix={distanceLabel()} conversion={conversion} />
  );
}

type FuelInputProps = UnitInputProps & {
  /** "L", "kg" or "kWh": only litres follow the account's volume unit. */
  fuelUnit: string;
};

/** A fuel quantity stored in litres (kg, kWh), typed in litres or gallons. */
export function VolumeInput({
  fuelUnit,
  decimals = 3,
  storedDecimals = decimals,
  ...props
}: FuelInputProps) {
  const conversion = volumeConversion(useRegional(), fuelUnit, decimals, storedDecimals);
  return (
    <UnitInput
      {...props}
      decimals={decimals}
      suffix={volumeLabel(fuelUnit)}
      conversion={conversion}
    />
  );
}

/** A fuel price stored per litre (kg, kWh), typed per litre or per gallon, in the account's currency. */
export function FuelPriceInput({
  fuelUnit,
  decimals = 3,
  storedDecimals = 6,
  suffix,
  ...props
}: Omit<FuelInputProps, "prefix"> & { suffix?: string }) {
  const conversion = priceConversion(useRegional(), fuelUnit, decimals, storedDecimals);
  const symbol = currencySymbol();
  const money = currencyAfter()
    ? { suffix: suffix ? `${symbol} ${suffix}` : symbol }
    : { prefix: symbol, suffix };
  return <UnitInput {...props} {...money} decimals={decimals} conversion={conversion} />;
}

/** Fuel economy stored in km per litre (kg, kWh), typed in the account's economy unit. */
export function EfficiencyInput({
  fuelUnit,
  decimals = 2,
  storedDecimals = 4,
  ...props
}: FuelInputProps) {
  const conversion = efficiencyConversion(useRegional(), fuelUnit, decimals, storedDecimals);
  return (
    <UnitInput
      {...props}
      decimals={decimals}
      suffix={efficiencyLabel(fuelUnit)}
      conversion={conversion}
    />
  );
}
