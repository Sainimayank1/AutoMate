import { OBD_PID_SPEED, type ObdPid } from "@automate/shared";

import { distanceLabel, distanceValue, formatNumber } from "@/utils/format";

import { isEngineEcu, type PidReading, type ReadingProblem } from "./obd/obd-client";

/** Engine speed, coolant and vehicle speed: the gauges (at most three, design skill); the rest are tiles. */
export const GAUGE_PIDS = [0x0c, 0x05, 0x0d];

export const PROBLEM_TEXT: Record<ReadingProblem, string> = {
  NO_ANSWER: "No answer",
  REFUSED: "The car declined",
  UNREADABLE: "Unreadable reply",
  OUT_OF_RANGE: "Outside the sensor's range",
};

/** A value older than this, for how often it's read, is marked stale. */
const STALE_AFTER_MS: Record<ObdPid["every"], number> = { 1: 10_000, 3: 20_000, 10: 60_000 };

/** The speed in the account's distance unit; everything else as the car reports it. */
export const displayValue = (definition: ObdPid, value: number) =>
  definition.pid === OBD_PID_SPEED ? (distanceValue(value, 0) ?? value) : value;

export const displayUnit = (definition: ObdPid) =>
  definition.pid === OBD_PID_SPEED ? (distanceLabel() === "mi" ? "mph" : "km/h") : definition.unit;

/** "812", "23.5"; the run time as "00:04:12". */
export function formatReading(definition: ObdPid, value: number): string {
  if (definition.unit === "s") {
    const pad = (part: number) => String(Math.floor(part)).padStart(2, "0");
    return `${pad(value / 3600)}:${pad((value % 3600) / 60)}:${pad(value % 60)}`;
  }
  const digits = definition.decimals;
  return formatNumber(displayValue(definition, value), {
    minFractionDigits: digits,
    maxFractionDigits: digits,
  });
}

/** "7E8 (engine)". */
export const ecuLabel = (ecu: string) => (isEngineEcu(ecu) ? `${ecu} (engine)` : ecu);

/** 90 → "1 h 30 min". */
export function formatMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} min`;
  return rest ? `${formatNumber(hours)} h ${rest} min` : `${formatNumber(hours)} h`;
}

/** Kilometres the car reported, in the account's distance unit. */
export const formatDistance = (km: number) =>
  `${formatNumber(distanceValue(km, 0) ?? km)} ${distanceLabel()}`;

/** "812 rpm"; the run time has no unit. */
export const formatWithUnit = (definition: ObdPid, value: number) =>
  definition.unit === "s"
    ? formatReading(definition, value)
    : `${formatReading(definition, value)} ${displayUnit(definition)}`;

export type ReadingView = {
  /** The number as text, or null: then "—" shows, never 0. */
  value: string | null;
  /** The age, or why there's no number. */
  note: string;
  stale: boolean;
};

export function readingView(
  definition: ObdPid,
  supported: boolean,
  reading: PidReading | undefined,
  now: number,
): ReadingView {
  if (!supported) return { value: null, note: "Not supported by this car", stale: false };
  if (!reading) return { value: null, note: "Waiting for the first reading", stale: false };
  if (reading.state !== "valid") {
    return { value: null, note: PROBLEM_TEXT[reading.problem], stale: false };
  }
  const seconds = Math.max(1, Math.round((now - reading.at) / 1000));
  return {
    value: formatReading(definition, reading.value),
    note: seconds < 60 ? `updated ${seconds} s ago` : `updated ${Math.round(seconds / 60)} min ago`,
    stale: now - reading.at > STALE_AFTER_MS[definition.every],
  };
}
