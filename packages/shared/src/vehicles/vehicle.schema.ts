import { z } from "zod";

import { paginationQuerySchema } from "../api/pagination.js";
import {
  optionalCode,
  optionalDate,
  optionalDecimal,
  optionalNumber,
  optionalInt,
  optionalText,
  requiredInt,
} from "../common/fields.js";
import type { VehicleAccess } from "./sharing.schema.js";

/** Vehicle contract (Garage, module 2) shared by apps/api (validation) and apps/web (forms). */

export const FuelType = {
  PETROL: "PETROL",
  DIESEL: "DIESEL",
  CNG: "CNG",
  ELECTRIC: "ELECTRIC",
  HYBRID: "HYBRID",
} as const;
export type FuelType = (typeof FuelType)[keyof typeof FuelType];

export const Transmission = {
  MANUAL: "MANUAL",
  AMT: "AMT",
  IMT: "IMT",
  CVT: "CVT",
  DCT: "DCT",
  AUTOMATIC: "AUTOMATIC",
} as const;
export type Transmission = (typeof Transmission)[keyof typeof Transmission];

export const VehicleCategory = {
  HATCHBACK: "HATCHBACK",
  SEDAN: "SEDAN",
  SUV: "SUV",
  MUV: "MUV",
  OTHER: "OTHER",
} as const;
export type VehicleCategory = (typeof VehicleCategory)[keyof typeof VehicleCategory];

/** Leased and family vehicles are planned (MODULES.md M2); loan details arrive with Expenses/EMI. */
export const OwnershipType = {
  OWNED: "OWNED",
  FINANCED: "FINANCED",
} as const;
export type OwnershipType = (typeof OwnershipType)[keyof typeof OwnershipType];

export const ODOMETER_MAX_KM = 2_000_000;

/** "hr-26 ev 4821" → "HR26EV4821". Stored and compared in this form; displayed with hyphens. */
export function normalizeRegistration(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Standard series (HR26EV4821, DL8CAB5678) and Bharat series (22BH1234AA). */
const REGISTRATION_PATTERNS = [/^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{1,4}$/, /^\d{2}BH\d{4}[A-Z]{1,2}$/];

export function isValidRegistration(normalized: string): boolean {
  return REGISTRATION_PATTERNS.some((pattern) => pattern.test(normalized));
}

const currentYear = () => new Date().getFullYear();

export const createVehicleSchema = z.object({
  /** Optional client-generated id (CLAUDE.md: offline-sync ready); the API generates one otherwise. */
  id: z.uuid("Invalid id").optional(),

  // Step 1 · Basic details
  make: z.string().trim().min(1, "Choose the manufacturer").max(40, "Use 40 characters or fewer"),
  model: z.string().trim().min(1, "Enter the model").max(60, "Use 60 characters or fewer"),
  variant: optionalText(60),
  manufacturingYear: requiredInt(
    1950,
    currentYear() + 1,
    `Enter a year between 1950 and ${currentYear() + 1}`,
  ),
  category: z.enum(VehicleCategory, { error: "Choose a category" }),
  registrationNumber: z
    .string({ error: "Enter the registration number" })
    .transform(normalizeRegistration)
    .pipe(
      z
        .string()
        .min(1, "Enter the registration number")
        .refine(isValidRegistration, "Enter a valid registration number, e.g. HR-26-EV-4821"),
    ),

  // Step 2 · Specifications
  fuelType: z.enum(FuelType, { error: "Choose the fuel type" }),
  transmission: z.enum(Transmission, { error: "Choose the transmission" }),
  engineCapacityCc: optionalInt(50, 10_000, "Enter the displacement in cc, e.g. 1462"),
  engineConfiguration: optionalText(60),
  /** Litres, to 0.1 L: a tank size in gallons converts without drifting. */
  fuelTankCapacityL: optionalNumber(1, 300, 1, "Enter the tank capacity, e.g. 45"),
  colour: optionalText(40),

  // Step 3 · Ownership
  ownershipType: z.enum(OwnershipType, { error: "Choose how you own it" }),
  purchaseDate: optionalDate({ pastOnly: true }),
  purchasePrice: optionalDecimal(10, 2, "Enter the price, e.g. 1145000"),
  odometerKm: requiredInt(0, ODOMETER_MAX_KM, "Enter the odometer reading, e.g. 8450"),

  // Step 4 · Vehicle info (all optional)
  registrationDate: optionalDate({ pastOnly: true }),
  vin: optionalCode(/^[A-Z0-9]{6,25}$/, "Use 6–25 letters and digits"),
  engineNumber: optionalCode(/^[A-Z0-9-]{4,25}$/, "Use 4–25 letters, digits or hyphens"),
  fuelSpecification: optionalText(80),
  engineOilSpecification: optionalText(80),
  tyreSize: optionalText(40),
  batteryType: optionalText(60),
  warrantyExpiryDate: optionalDate({ pastOnly: false }),
  warrantyKmLimit: optionalInt(0, ODOMETER_MAX_KM, "Enter the warranty limit, e.g. 100000"),
  notes: optionalText(1000),
});

/** PATCH: every field optional; `null` clears an optional field, a missing key leaves it unchanged. */
export const updateVehicleSchema = createVehicleSchema.omit({ id: true }).partial();

/** `GET /vehicles`: vehicles in use (default) or the archived ones, a page at a time. */
export const vehicleListQuerySchema = paginationQuerySchema.extend({
  archived: z.stringbool().default(false),
});
export type VehicleListQuery = z.output<typeof vehicleListQuerySchema>;

export type CreateVehicleInput = z.input<typeof createVehicleSchema>;
export type CreateVehicleValues = z.output<typeof createVehicleSchema>;
export type UpdateVehicleInput = z.input<typeof updateVehicleSchema>;
export type UpdateVehicleValues = z.output<typeof updateVehicleSchema>;

/** A vehicle's photo: short-lived links (an hour), the full photo and a small preview. */
export interface VehiclePhoto {
  /** The attachment's id (remove it with `DELETE /attachments/:id`). */
  id: string;
  url: string;
  thumbnailUrl: string;
}

/** A vehicle as the API returns it. Dates are YYYY-MM-DD, money is a decimal string. */
export interface Vehicle {
  id: string;
  make: string;
  model: string;
  variant: string | null;
  manufacturingYear: number;
  category: VehicleCategory;
  /** Normalised: "HR26EV4821". */
  registrationNumber: string;
  registrationDate: string | null;
  fuelType: FuelType;
  transmission: Transmission;
  engineCapacityCc: number | null;
  engineConfiguration: string | null;
  fuelTankCapacityL: number | null;
  colour: string | null;
  ownershipType: OwnershipType;
  purchaseDate: string | null;
  purchasePrice: string | null;
  odometerKm: number;
  vin: string | null;
  engineNumber: string | null;
  fuelSpecification: string | null;
  engineOilSpecification: string | null;
  tyreSize: string | null;
  batteryType: string | null;
  warrantyExpiryDate: string | null;
  warrantyKmLimit: number | null;
  notes: string | null;
  /** 0–100: how much of the applicable profile is filled in (computed by the API). */
  profileCompletion: number;
  /** Null without a photo, or when storage can't sign a link. */
  photo: VehiclePhoto | null;
  /** The signed-in user's role and who it's shared with. */
  access?: VehicleAccess;
  /** ISO timestamp when archived; null for vehicles in use. */
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
