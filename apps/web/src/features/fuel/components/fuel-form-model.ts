import {
  checkFuelEntry,
  type FuelEntry,
  fuelEntryBaseSchema,
  FUELS_FOR_VEHICLE,
  type FuelType,
  type PaymentMethod,
  type Vehicle,
  wallClock,
  zonedInstant,
} from "@automate/shared";
import { parseISO } from "date-fns";
import { z } from "zod";

import { accountTimeZone } from "@/utils/account-time";
import { formatCurrency } from "@/utils/format";

/**
 * Form state for adding and editing a fill-up: inputs hold strings, `fuelFormSchema` turns them
 * into the API payload ("1,481.34" → "1481.34", "" → null).
 */
export type FuelFormValues = {
  vehicleId: string;
  /** A `datetime-local` value on the account's clock (its time zone), e.g. "2026-11-26T19:45". */
  filledAt: string;
  odometerKm: string;
  fuelType: FuelType;
  quantity: string;
  pricePerUnit: string;
  totalAmount: string;
  isFullTank: boolean;
  missedPrevious: boolean;
  stationName: string;
  paymentMethod: PaymentMethod | "";
  /** Set from the device, never typed: see `LocationField`. */
  latitude: number | null;
  longitude: number | null;
  location: string;
  /** From the device with the position; null when unknown. */
  locationAccuracyM: number | null;
  locationCapturedAt: string | null;
  /** The linked station, shown only (links change in the Stations tab, never through this form). */
  stationId: string | null;
  notes: string;
};

/** An instant as a `datetime-local` value on the account's clock, not the browser's. */
export function toLocalDateTime(date: Date) {
  const clock = wallClock(date, accountTimeZone());
  return `${clock.date}T${clock.time}`;
}

/** A `datetime-local` value read on the account's clock; null if it isn't one. */
export function fromLocalDateTime(local: string): Date | null {
  const parts = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2})?$/.exec(local);
  const date = parts && zonedInstant(parts[1]!, accountTimeZone(), parts[2]);
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

/** The shared schema, plus the vehicle (it goes in the URL, not the body) and the local date-time. */
export const fuelFormSchema = fuelEntryBaseSchema
  .omit({ id: true })
  .extend({
    vehicleId: z.string().min(1, "Choose a vehicle"),
    filledAt: z
      .string()
      .min(1, "Enter the date and time of the fill-up")
      .transform((local, ctx) => {
        const date = fromLocalDateTime(local);
        if (!date) {
          ctx.addIssue({ code: "custom", message: "Enter a valid date and time" });
          return z.NEVER;
        }
        return date.toISOString();
      })
      .pipe(fuelEntryBaseSchema.shape.filledAt),
  })
  .superRefine((values, ctx) => checkFuelEntry(values, ctx, formatCurrency));

export type FuelFormOutput = z.output<typeof fuelFormSchema>;

/** "32.400" → "32.4", "3380.00" → "3380": what a person would type. */
const trimDecimal = (value: string) => (value.includes(".") ? value.replace(/\.?0+$/, "") : value);

/** New fill-up: now, a full tank of the vehicle's main fuel, at the last price and payment method. */
export function newFuelForm(vehicle: Vehicle, history: FuelEntry[] = []): FuelFormValues {
  const fuelType = FUELS_FOR_VEHICLE[vehicle.fuelType][0];
  const last = history.find((entry) => entry.fuelType === fuelType);
  return {
    vehicleId: vehicle.id,
    filledAt: toLocalDateTime(new Date()),
    odometerKm: "",
    fuelType,
    quantity: "",
    pricePerUnit: last ? trimDecimal(last.pricePerUnit) : "",
    totalAmount: "",
    isFullTank: true,
    missedPrevious: false,
    stationName: "",
    paymentMethod: history[0]?.paymentMethod ?? "",
    latitude: null,
    longitude: null,
    location: "",
    locationAccuracyM: null,
    locationCapturedAt: null,
    stationId: null,
    notes: "",
  };
}

export function toFuelForm(entry: FuelEntry): FuelFormValues {
  return {
    vehicleId: entry.vehicleId,
    filledAt: toLocalDateTime(parseISO(entry.filledAt)),
    odometerKm: String(entry.odometerKm),
    fuelType: entry.fuelType,
    quantity: trimDecimal(entry.quantity),
    pricePerUnit: trimDecimal(entry.pricePerUnit),
    totalAmount: trimDecimal(entry.totalAmount),
    isFullTank: entry.isFullTank,
    missedPrevious: entry.missedPrevious,
    stationName: entry.stationName ?? "",
    paymentMethod: entry.paymentMethod ?? "",
    latitude: entry.latitude,
    longitude: entry.longitude,
    location: entry.location ?? "",
    locationAccuracyM: entry.locationAccuracyM,
    locationCapturedAt: entry.locationCapturedAt,
    stationId: entry.stationId,
    notes: entry.notes ?? "",
  };
}
