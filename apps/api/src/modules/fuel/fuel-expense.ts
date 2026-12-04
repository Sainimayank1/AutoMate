import { FUEL_CATEGORY_KEY, FUEL_UNIT, FuelType, todayIn } from "@automate/shared";

import type { TextFormat } from "@/common/format";
import type { FuelEntry as FuelEntryRow } from "@/generated/prisma/client";
import type { LinkedExpense } from "@/modules/expenses/linked-expenses.service";

const SUBCATEGORY_BY_FUEL: Record<FuelType, string> = {
  [FuelType.PETROL]: "FUEL.PETROL",
  [FuelType.DIESEL]: "FUEL.DIESEL",
  [FuelType.CNG]: "FUEL.CNG",
  [FuelType.ELECTRIC]: "FUEL.EV_CHARGING",
  [FuelType.HYBRID]: "FUEL.PETROL",
};

/**
 * A fill-up as the expense it is (Fuel → Expenses), dated by the day it was filled in the
 * account's time zone (00:30 on 1 Nov belongs to November). The migration that backfilled existing
 * fill-ups builds the same fields in SQL (20261127*_link_fuel_expenses): keep them in step.
 */
export function toFuelExpense(
  row: FuelEntryRow,
  { formatter, regional }: TextFormat,
): LinkedExpense {
  const unit = FUEL_UNIT[row.fuelType];
  // The stored quantity and price exactly, in the stored unit: the text is saved with the expense.
  const price = row.pricePerUnit.toString();
  const { currencySymbol: symbol } = formatter;
  return {
    userId: row.userId,
    vehicleId: row.vehicleId,
    source: "FUEL",
    sourceId: row.id,
    categoryKey: FUEL_CATEGORY_KEY,
    subcategoryKey: SUBCATEGORY_BY_FUEL[row.fuelType],
    title: row.stationName ?? "Fuel fill-up",
    amount: row.totalAmount.toFixed(2),
    date: todayIn(regional.timeZone, row.filledAt),
    paymentMethod: row.paymentMethod,
    vendor: row.stationName,
    odometerKm: row.odometerKm,
    // "32.4 L at ₹104.32/L" (Decimal#toString drops trailing zeros, like trim_scale in SQL).
    description: `${row.quantity.toString()} ${unit} at ${formatter.currencyAfter ? `${price} ${symbol}` : `${symbol}${price}`}/${unit}`,
    notes: row.notes,
  };
}
