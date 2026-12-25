import {
  addDays,
  type FuelEntry,
  type FuelFilters,
  type FuelLocation,
  zonedInstant,
} from "@automate/shared";

import { decimalText } from "@/common/decimal";
import type { FuelEntry as FuelEntryRow, Prisma } from "@/generated/prisma/client";

import type { FillMileage } from "./fuel.calculations";

/** The user's fill-ups matching the shared filters; days are the account's own (`timeZone`). */
export function fuelEntryWhere(
  userId: string,
  { vehicleId, from, to, fuelType }: FuelFilters,
  timeZone: string,
): Prisma.FuelEntryWhereInput {
  return {
    userId,
    ...(vehicleId && { vehicleId }),
    ...(fuelType && { fuelType }),
    ...((from || to) && {
      filledAt: {
        ...(from && { gte: zonedInstant(from, timeZone) }),
        ...(to && { lt: zonedInstant(addDays(to, 1), timeZone) }),
      },
    }),
  };
}

/** The columns a map point reads: no notes, payment or other details the map doesn't show. */
export const FUEL_LOCATION_SELECT = {
  id: true,
  vehicleId: true,
  filledAt: true,
  latitude: true,
  longitude: true,
  location: true,
  locationCapturedAt: true,
  stationId: true,
  stationName: true,
  fuelType: true,
  quantity: true,
  totalAmount: true,
  odometerKm: true,
} as const;

/** A located fill-up for the map (rows are queried with a location, so the pair is set). */
export function toFuelLocation(
  row: Pick<FuelEntryRow, keyof typeof FUEL_LOCATION_SELECT>,
): FuelLocation {
  return {
    id: row.id,
    vehicleId: row.vehicleId,
    filledAt: row.filledAt.toISOString(),
    latitude: row.latitude!.toNumber(),
    longitude: row.longitude!.toNumber(),
    location: row.location,
    locationCapturedAt: row.locationCapturedAt?.toISOString() ?? null,
    stationId: row.stationId,
    stationName: row.stationName,
    fuelType: row.fuelType,
    quantity: row.quantity.toFixed(3),
    totalAmount: row.totalAmount.toFixed(2),
    odometerKm: row.odometerKm,
  };
}

/** The only public shape of a fuel entry row, with its place in the mileage sequence. */
export function toFuelEntry(
  row: FuelEntryRow,
  { distanceKm, mileage, status }: FillMileage,
): FuelEntry {
  return {
    id: row.id,
    vehicleId: row.vehicleId,
    filledAt: row.filledAt.toISOString(),
    odometerKm: row.odometerKm,
    fuelType: row.fuelType,
    quantity: row.quantity.toFixed(3),
    pricePerUnit: decimalText(row.pricePerUnit, 3),
    totalAmount: row.totalAmount.toFixed(2),
    isFullTank: row.isFullTank,
    missedPrevious: row.missedPrevious,
    stationName: row.stationName,
    latitude: row.latitude?.toNumber() ?? null,
    longitude: row.longitude?.toNumber() ?? null,
    location: row.location,
    locationAccuracyM: row.locationAccuracyM,
    locationCapturedAt: row.locationCapturedAt?.toISOString() ?? null,
    stationId: row.stationId,
    paymentMethod: row.paymentMethod,
    notes: row.notes,
    distanceKm,
    mileage: mileage?.toFixed(2) ?? null,
    mileageStatus: status,
    createdById: row.createdById,
    updatedById: row.updatedById,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
