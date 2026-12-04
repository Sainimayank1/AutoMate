import {
  ReportingPeriod,
  type SystemTripCategoryKey,
  type TimeOfDay,
  TRIP_COST_EXPENSE,
  type TripCostCategory,
  type TripLengthBand,
  type TripMethod,
} from "@automate/shared";
import { CalendarClock, type LucideIcon, PencilLine, XCircle } from "lucide-react";

import type { StatusTone } from "@/components/common/status-badge";
import { distanceLabel, distanceValue, formatNumber } from "@/utils/format";

/** The trip types' colours (color-system.md "Charts"); the user's own share the neutral one. */
const TYPE_COLORS: Record<SystemTripCategoryKey, string> = {
  COMMUTE: "var(--chart-1)",
  PERSONAL: "var(--chart-2)",
  ROAD_TRIP: "var(--chart-3)",
  BUSINESS: "var(--chart-4)",
  ERRANDS: "var(--chart-5)",
  AIRPORT_RAILWAY: "var(--chart-2)",
  OTHER: "var(--muted-foreground)",
};
export const typeColor = (key: SystemTripCategoryKey | null) =>
  key ? TYPE_COLORS[key] : "var(--muted-foreground)";

export const METHOD_LABELS: Record<TripMethod, string> = {
  ODOMETER: "Odometer readings",
  DISTANCE: "Distance entered",
  ROUTE: "Route distance",
};

/** The periods the trips pages offer, in picker order. */
export const TRIP_PERIODS = [
  ReportingPeriod.THIS_WEEK,
  ReportingPeriod.THIS_MONTH,
  ReportingPeriod.LAST_MONTH,
  ReportingPeriod.LAST_3_MONTHS,
  ReportingPeriod.LAST_6_MONTHS,
  ReportingPeriod.THIS_YEAR,
  ReportingPeriod.CUSTOM,
  ReportingPeriod.ALL_TIME,
] as const;
export type TripPeriod = (typeof TRIP_PERIODS)[number];

export const COST_LABELS: Record<TripCostCategory | "FUEL", string> = {
  FUEL: "Fuel",
  TOLL: "Toll",
  PARKING: "Parking",
  FOOD: "Food",
  ACCOMMODATION: "Accommodation",
  OTHER: "Other",
};

export const COST_COLORS: Record<TripCostCategory | "FUEL", string> = {
  FUEL: "var(--chart-1)",
  TOLL: "var(--chart-2)",
  PARKING: "var(--chart-3)",
  FOOD: "var(--chart-4)",
  ACCOMMODATION: "var(--chart-5)",
  OTHER: "var(--muted-foreground)",
};

/** Whether a cost of this kind is also one of the vehicle's expenses. */
export const isVehicleCost = (category: TripCostCategory) => !!TRIP_COST_EXPENSE[category];

/** A plan's status as a badge (colour + icon + label). */
export const PLAN_STATUS: Record<
  "DRAFT" | "PLANNED" | "CANCELLED",
  { label: string; tone: StatusTone; icon: LucideIcon }
> = {
  DRAFT: { label: "Draft", tone: "neutral", icon: PencilLine },
  PLANNED: { label: "Planned", tone: "info", icon: CalendarClock },
  CANCELLED: { label: "Cancelled", tone: "warning", icon: XCircle },
};

/** The API's length bands, in km. */
const LENGTH_BANDS: Record<TripLengthBand, [number | null, number | null]> = {
  UNDER_10: [null, 10],
  "10_50": [10, 50],
  "50_100": [50, 100],
  "100_300": [100, 300],
  "300_PLUS": [300, null],
};

/** "Under 10 km", "10–50 km", "300+ km" (in miles: "Under 6 mi", "6–31 mi"). */
export function lengthBandLabel(band: TripLengthBand): string {
  const [from, to] = LENGTH_BANDS[band];
  const number = (km: number) => formatNumber(distanceValue(km, 0));
  const unit = distanceLabel();
  if (from === null) return `Under ${number(to!)} ${unit}`;
  return to === null ? `${number(from)}+ ${unit}` : `${number(from)}–${number(to)} ${unit}`;
}

export const TIME_OF_DAY_LABELS: Record<TimeOfDay, string> = {
  MORNING: "Morning",
  AFTERNOON: "Afternoon",
  EVENING: "Evening",
  NIGHT: "Night",
};

/** Monday first, matching the API's weekday 1–7. */
export const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
