import { z } from "zod";

import { optionalText } from "../common/fields.js";
import { latitudeSchema, longitudeSchema } from "../maps/maps.schema.js";
import type { FuelType } from "../vehicles/vehicle.schema.js";
import type { FUEL_UNIT } from "./fuel.schema.js";

/**
 * Fuel stations (module 3, docs/architecture/fuel-stations.md). A fill-up's coordinates are where
 * the device was, not proof of a pump: a station is linked only when the user chooses one.
 */

/** Where a station's identity comes from. */
export const StationSource = {
  /** An OpenStreetMap fuel station; `sourceId` is its "node/123" id. */
  OSM: "OSM",
  /** Named by the user. */
  USER: "USER",
} as const;
export type StationSource = (typeof StationSource)[keyof typeof StationSource];

/** How well a candidate fits where the fill-up was logged. A hint for the user, never a link. */
export const StationConfidence = {
  /** Clearly the nearest, within the position's accuracy, logged at the time of the fill-up. */
  LIKELY: "LIKELY",
  POSSIBLE: "POSSIBLE",
  FAR: "FAR",
} as const;
export type StationConfidence = (typeof StationConfidence)[keyof typeof StationConfidence];

/** Candidates are looked for within this distance of the fill-up's position. */
export const STATION_SEARCH_RADIUS_M = 500;
/** A position taken this long before or after the fill-up may not be where it was bought. */
export const LOCATION_LATE_MINUTES = 30;
/** Farther than this (or the position's accuracy plus 100 m) a candidate shows as far. */
const POSSIBLE_WITHIN_M = 300;
/** The nearest must beat the next by this much to be "likely": two pumps across a road aren't. */
const CLEAR_LEAD_M = 100;
/** Assumed when the device didn't report accuracy. */
const DEFAULT_ACCURACY_M = 30;

type Point = { latitude: number; longitude: number };

/** Great-circle distance in whole metres (haversine). */
export function distanceM(a: Point, b: Point): number {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const h =
    Math.sin(rad(b.latitude - a.latitude) / 2) ** 2 +
    Math.cos(rad(a.latitude)) *
      Math.cos(rad(b.latitude)) *
      Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
  return Math.round(2 * 6_371_008.8 * Math.asin(Math.sqrt(h)));
}

/** Minutes between the fill-up and its position's capture (null when the capture time is unknown). */
export function captureGapMinutes(filledAt: string, capturedAt: string | null): number | null {
  return capturedAt === null
    ? null
    : Math.round(Math.abs(Date.parse(capturedAt) - Date.parse(filledAt)) / 60_000);
}

/**
 * Nearest first, each with a confidence. "Likely" needs a position taken within
 * `LOCATION_LATE_MINUTES` of the fill-up (older fill-ups don't know, so never are), the nearest
 * candidate within the position's accuracy plus 50 m, and no other within 100 m more of it.
 */
export function rateCandidates<T extends { distanceM: number }>(
  candidates: T[],
  fill: { filledAt: string; locationCapturedAt: string | null; locationAccuracyM: number | null },
): (T & { confidence: StationConfidence })[] {
  const sorted = [...candidates].sort((a, b) => a.distanceM - b.distanceM);
  const accuracy = fill.locationAccuracyM ?? DEFAULT_ACCURACY_M;
  const gap = captureGapMinutes(fill.filledAt, fill.locationCapturedAt);
  const onTime = gap !== null && gap <= LOCATION_LATE_MINUTES;
  return sorted.map((candidate, index) => {
    const next = sorted[index + 1];
    const confidence =
      candidate.distanceM > Math.max(POSSIBLE_WITHIN_M, accuracy + 100)
        ? StationConfidence.FAR
        : index === 0 &&
            onTime &&
            candidate.distanceM <= accuracy + 50 &&
            (!next || next.distanceM - candidate.distanceM >= CLEAR_LEAD_M)
          ? StationConfidence.LIKELY
          : StationConfidence.POSSIBLE;
    return { ...candidate, confidence };
  });
}

// ---- schemas

const stationName = z
  .string({ error: "Enter the station's name" })
  .trim()
  .min(1, "Enter the station's name")
  .max(80, "Use 80 characters or fewer");

/** A pump from OpenStreetMap, as the candidates returned it. */
export const osmStationSchema = z.object({
  sourceId: z.string().regex(/^(node|way|relation)\/\d{1,20}$/, "Invalid OpenStreetMap id"),
  name: stationName,
  address: optionalText(200),
  latitude: latitudeSchema,
  longitude: longitudeSchema,
});

/** A typed station name (the "Not listed?" field). */
export const stationNameSchema = z.object({ name: stationName });

/**
 * `PUT /vehicles/:vehicleId/fuel-entries/:id/station`: exactly one of your stations, a pump from
 * OpenStreetMap, or a name (placed at the fill-up's position).
 */
export const fuelStationLinkSchema = z
  .object({
    stationId: z.uuid("Invalid station").optional(),
    openStreetMap: osmStationSchema.optional(),
    name: stationName.optional(),
  })
  .refine(
    (link) => [link.stationId, link.openStreetMap, link.name].filter(Boolean).length === 1,
    "Choose one station",
  );

/** `POST …/station-candidates`: your stations near the fill-up, plus OpenStreetMap's if asked. */
export const stationCandidatesQuerySchema = z.object({
  openStreetMap: z.boolean().default(false),
});

/** A station in a backup (restored as the restoring account's own). */
export const backupFuelStationSchema = z.object({
  source: z.enum(StationSource),
  sourceId: z.string().max(40).nullable(),
  name: stationName,
  address: optionalText(200),
  latitude: latitudeSchema,
  longitude: longitudeSchema,
});

export type OsmStationValues = z.output<typeof osmStationSchema>;
export type FuelStationLinkValues = z.output<typeof fuelStationLinkSchema>;
export type StationCandidatesQuery = z.output<typeof stationCandidatesQuerySchema>;
export type BackupFuelStation = z.output<typeof backupFuelStationSchema>;

export interface FuelStation {
  id: string;
  source: StationSource;
  sourceId: string | null;
  name: string;
  address: string | null;
  latitude: number;
  longitude: number;
}

/** A station that may be where a fill-up was bought: one of yours, or one from OpenStreetMap. */
export interface StationCandidate {
  /** Set when it's already one of your stations. */
  stationId: string | null;
  source: StationSource;
  sourceId: string | null;
  name: string;
  address: string | null;
  latitude: number;
  longitude: number;
  /** From the fill-up's position. */
  distanceM: number;
  confidence: StationConfidence;
}

/** Fuel bought in one unit: litres, kg and kWh are never added together. */
export interface StationQuantity {
  unit: (typeof FUEL_UNIT)[FuelType];
  visits: number;
  total: string;
  /** Per fill-up. */
  average: string;
}

/** One vehicle's fill-ups at a station. */
export interface StationVehicleUse {
  vehicleId: string;
  visits: number;
  totalAmount: string;
  /** ISO instant. */
  lastVisit: string;
}

/** A station's figures from the saved fill-ups linked to it (after the filters). */
export interface StationStats {
  visits: number;
  totalAmount: string;
  /** Per fill-up; null with no visits. */
  averageAmount: string | null;
  /** One per unit, most visits first. */
  quantities: StationQuantity[];
  firstVisit: string | null;
  lastVisit: string | null;
  /** Most visits first, so the first is the most used. */
  vehicles: StationVehicleUse[];
}

/** A station's spend in one month ("YYYY-MM", the account's time zone). */
export interface StationMonth {
  month: string;
  visits: number;
  totalAmount: string;
}

/** Observed mileage is shown only from this many observations. */
export const MIN_MILEAGE_OBSERVATIONS = 3;

/**
 * One vehicle's observed mileage after full tanks filled at a station, in one fuel. An observation
 * is a full tank bought there (and every top-up before the next full tank bought there too) and
 * the distance to that next full tank, by the full-tank method. Not a measure of fuel quality.
 */
export interface StationMileage {
  vehicleId: string;
  fuelType: FuelType;
  /** Full tanks filled at the station (after the filters). */
  fullTanks: number;
  observations: number;
  /** km per unit over the observations; null below `MIN_MILEAGE_OBSERVATIONS`. */
  mileage: string | null;
  /** The vehicle's own figure over all its full tanks of this fuel, for context; null with none. */
  overall: { mileage: string; observations: number } | null;
}

/** `GET /fuel-stations/:id`. */
export interface FuelStationDetails extends FuelStation {
  stats: StationStats;
  /** Percent (1 decimal) of the fuel spend the filters cover; null when that is nothing. */
  share: number | null;
  /** First to last visit, months without one at zero. */
  months: StationMonth[];
  /** Most observations first. */
  mileage: StationMileage[];
}

/** `GET /fuel-stations`: a station with its figures after the filters. */
export interface StationRanking extends FuelStation {
  stats: StationStats;
  share: number | null;
}

/** `GET /fuel-stations/summary`: your stations together, and how many fill-ups have one. */
export interface StationsSummary {
  /** Stations with a visit after the filters. */
  stations: number;
  /** Fill-ups linked to a station, and what they cost. */
  visits: number;
  totalAmount: string;
  share: number | null;
  quantities: StationQuantity[];
  /** Every fill-up the filters cover (data quality: how much of it the station figures see). */
  fillUps: {
    total: number;
    totalAmount: string;
    /** No station, but a location to identify one from. */
    locatedUnlinked: number;
    /** Neither. */
    unlocated: number;
  };
}

/** A fill-up on a station's page: whether it has a location, never the coordinates. */
export interface StationFillUp {
  id: string;
  vehicleId: string;
  filledAt: string;
  fuelType: FuelType;
  quantity: string;
  pricePerUnit: string;
  totalAmount: string;
  odometerKm: number;
  located: boolean;
  locationCapturedAt: string | null;
  stationId: string | null;
  /** The mileage observed after this fill-up when it counts for the station (see `StationMileage`). */
  observation: { mileage: string; distanceKm: number } | null;
}

export interface StationCandidates {
  /** Nearest first, within `STATION_SEARCH_RADIUS_M`. */
  candidates: StationCandidate[];
  /** Whether OpenStreetMap was searched (only when asked). */
  openStreetMap: boolean;
}
