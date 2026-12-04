import {
  Banknote,
  DollarSign,
  Euro,
  IndianRupee,
  type LucideIcon,
  type LucideProps,
  PoundSterling,
  Receipt,
  ReceiptEuro,
  ReceiptIndianRupee,
  ReceiptPoundSterling,
  ReceiptSwissFranc,
  ReceiptText,
  SwissFranc,
} from "lucide-react";
import { forwardRef } from "react";

import { useRegionalStore } from "@/stores/regional-store";

const DOLLARS = ["USD", "AUD", "CAD", "NZD", "SGD", "HKD"];

/** A lucide icon (registries and maps hold `LucideIcon`s) that follows the account's currency. */
function currencyIcon(
  name: string,
  icons: Record<string, LucideIcon>,
  dollar: LucideIcon,
  other: LucideIcon,
): LucideIcon {
  const Icon = forwardRef<SVGSVGElement, LucideProps>(function Icon(props, ref) {
    const currency = useRegionalStore((state) => state.regional.currency);
    const Chosen = icons[currency] ?? (DOLLARS.includes(currency) ? dollar : other);
    return <Chosen ref={ref} {...props} />;
  });
  Icon.displayName = name;
  return Icon;
}

/** ₹, $, €, £, CHF; a banknote for other currencies. */
export const CurrencyIcon = currencyIcon(
  "CurrencyIcon",
  { INR: IndianRupee, EUR: Euro, GBP: PoundSterling, CHF: SwissFranc },
  DollarSign,
  Banknote,
);

/** A receipt with the account's currency on it (Expenses). */
export const ReceiptCurrencyIcon = currencyIcon(
  "ReceiptCurrencyIcon",
  { INR: ReceiptIndianRupee, EUR: ReceiptEuro, GBP: ReceiptPoundSterling, CHF: ReceiptSwissFranc },
  Receipt,
  ReceiptText,
);
