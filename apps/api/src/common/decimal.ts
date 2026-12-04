import type { Prisma } from "@/generated/prisma/client";

/**
 * A decimal as the API sends it: at least `min` decimals, more (up to `max`) only when they
 * aren't zeros, so "104.320" stays as it was and a price typed per gallon keeps its precision.
 */
export function decimalText(value: Prisma.Decimal, min: number, max = 6): string {
  const rounded = value.toDecimalPlaces(max);
  return rounded.toFixed(Math.max(min, rounded.decimalPlaces()));
}
