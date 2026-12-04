import { NumberInput, type NumberInputProps } from "@/components/common/number-input";
import { currencyAfter, currencySymbol } from "@/utils/format";

/** An amount in the account's currency: its symbol before (₹, $) or after (€ in de-DE). */
export function MoneyInput({
  decimals = 2,
  ...props
}: Omit<NumberInputProps, "prefix" | "suffix">) {
  const symbol = currencySymbol();
  return (
    <NumberInput
      {...props}
      decimals={decimals}
      {...(currencyAfter() ? { suffix: symbol } : { prefix: symbol })}
    />
  );
}
