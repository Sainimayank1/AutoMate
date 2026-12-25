import { z } from "zod";

import { paginationQuerySchema } from "../api/pagination.js";
import { optionalText } from "../common/fields.js";
import { type DtcKind, MONITOR_NAMES, type MonitorStatus } from "./dtc.js";
import { OBD_LIVE_PIDS, OBD_SCAN_PIDS, type ObdPid } from "./obd-pids.js";
import type { Authored } from "../vehicles/sharing.schema.js";

/**
 * Saved fault code scans (Diagnostics phase 4). The web reads and decodes the car's replies; the
 * API checks every value against the same registry and keeps the scan. Rules:
 * docs/architecture/diagnostics.md.
 */

export type ScanStep = "STATUS" | "STORED" | "PENDING" | "PERMANENT" | "FREEZE_FRAME" | "COUNTERS";

export const SCAN_STEPS: readonly ScanStep[] = [
  "STATUS",
  "STORED",
  "PENDING",
  "PERMANENT",
  "FREEZE_FRAME",
  "COUNTERS",
];

/** The steps that read code lists: a code missing from a scan means something only if they all ran. */
export const CODE_STEPS: readonly ScanStep[] = ["STORED", "PENDING", "PERMANENT"];

export const DTC_KINDS: readonly DtcKind[] = ["STORED", "PENDING", "PERMANENT"];

/** Where a saved scan was read from: never the simulator. */
export const DIAGNOSTIC_TRANSPORTS = ["BLE", "SERIAL"] as const;
export type DiagnosticTransport = (typeof DIAGNOSTIC_TRANSPORTS)[number];

/** How a finished step ended: "unsupported" when the car declined or doesn't list it. */
export type ScanStepResult =
  | { state: "done" }
  | { state: "unsupported" }
  | { state: "failed"; problem: "NO_ANSWER" | "UNREADABLE" };

export type ScanCode = { code: string; kind: DtcKind; ecu: string };
export type EcuStatus = MonitorStatus & { ecu: string };
export type ScanReading = { pid: number; value: number };
export type FreezeFrame = { code: string; ecu: string; values: ScanReading[] };

/** Every code list was read (or the car doesn't support it), so a missing code is really missing. */
export const codesComplete = (steps: Record<ScanStep, ScanStepResult>) =>
  CODE_STEPS.every((step) => steps[step].state !== "failed");

const ecu = z.string().regex(/^[0-9A-F]{2,8}$/, "Unknown ECU address");
/** A trouble code as the car reports it: P0301, U0100. */
export const dtcCodeSchema = z.string().regex(/^[PCBU][0-3][0-9A-F]{3}$/, "Not a trouble code");

const stepResult = z.discriminatedUnion("state", [
  z.object({ state: z.literal("done") }),
  z.object({ state: z.literal("unsupported") }),
  z.object({ state: z.literal("failed"), problem: z.enum(["NO_ANSWER", "UNREADABLE"]) }),
]);

/** A value the PID can really give (the registry's plausible range), else refused. */
const reading = (pids: readonly ObdPid[]) =>
  z.object({ pid: z.number().int(), value: z.number() }).refine(({ pid, value }) => {
    const definition = pids.find((item) => item.pid === pid);
    return !!definition && value >= definition.min && value <= definition.max;
  }, "Not a reading this sensor can give");

const monitorStatus = z.object({
  ecu,
  milOn: z.boolean(),
  confirmedCount: z.number().int().min(0).max(127),
  ignition: z.enum(["SPARK", "COMPRESSION"]),
  monitors: z
    .array(
      z.object({
        name: z.string().refine((name) => MONITOR_NAMES.includes(name), "Unknown monitor"),
        state: z.enum(["COMPLETE", "INCOMPLETE", "UNSUPPORTED"]),
      }),
    )
    .max(11),
});

/** `POST /vehicles/:vehicleId/diagnostic-scans`; also a backup's row. */
export const createDiagnosticScanSchema = z.object({
  /** Client-generated; a retried save with the same id returns the saved scan. */
  id: z.uuid().optional(),
  /** When the scan started. */
  scannedAt: z.iso
    .datetime({ offset: true, error: "Use a date and time" })
    .refine(
      (value) => Date.parse(value) <= Date.now() + 24 * 60 * 60 * 1000,
      "A scan can't be in the future",
    ),
  transport: z.enum(DIAGNOSTIC_TRANSPORTS, {
    error: "Only scans read from a real adapter can be saved",
  }),
  /** The adapter's name as the browser lists it. */
  adapterName: optionalText(80),
  /** What the adapter reports itself as ("ELM327 v1.5"): clones misreport it. */
  adapterVersion: optionalText(40),
  /** `ATDPN`'s protocol number. */
  protocol: z.string().regex(/^[1-9A-C]$/, "Unknown OBD protocol"),
  /** The ECUs that answered when connecting. */
  ecus: z.array(ecu).max(16).default([]),
  /** The service 01 PIDs the car listed. */
  supportedPids: z.array(z.number().int().min(1).max(0xff)).max(256).default([]),
  steps: z.object({
    STATUS: stepResult,
    STORED: stepResult,
    PENDING: stepResult,
    PERMANENT: stepResult,
    FREEZE_FRAME: stepResult,
    COUNTERS: stepResult,
  }),
  statuses: z.array(monitorStatus).max(16).default([]),
  codes: z
    .array(z.object({ code: dtcCodeSchema, kind: z.enum(["STORED", "PENDING", "PERMANENT"]), ecu }))
    .max(200)
    .default([])
    .refine(
      (codes) =>
        new Set(codes.map((item) => `${item.code}/${item.kind}/${item.ecu}`)).size === codes.length,
      "A code is listed twice",
    ),
  freezeFrame: z
    .object({
      code: dtcCodeSchema,
      ecu,
      values: z.array(reading(OBD_LIVE_PIDS)).max(OBD_LIVE_PIDS.length),
    })
    .nullable()
    .default(null),
  /** Distance, time and warm-ups since codes were cleared (PIDs 21, 4D, 31, 4E, 30). */
  counters: z.array(reading(OBD_SCAN_PIDS)).max(OBD_SCAN_PIDS.length).default([]),
  notes: optionalText(1000),
});
export type CreateDiagnosticScanInput = z.input<typeof createDiagnosticScanSchema>;
export type CreateDiagnosticScanValues = z.output<typeof createDiagnosticScanSchema>;

/** Only the notes change: what the car reported stays as it was read. */
export const updateDiagnosticScanSchema = z.object({ notes: optionalText(1000) });
export type UpdateDiagnosticScanValues = z.output<typeof updateDiagnosticScanSchema>;

export const diagnosticScanListQuerySchema = paginationQuerySchema.extend({
  /** Only scans that reported this code. */
  code: dtcCodeSchema.optional(),
});
export type DiagnosticScanListQuery = z.output<typeof diagnosticScanListQuerySchema>;

export interface DiagnosticScan extends Authored {
  id: string;
  vehicleId: string;
  scannedAt: string;
  transport: DiagnosticTransport;
  adapterName: string | null;
  adapterVersion: string | null;
  protocol: string;
  ecus: string[];
  supportedPids: number[];
  steps: Record<ScanStep, ScanStepResult>;
  /** PARTIAL: a step failed, so something the car may have reported wasn't read. */
  status: "COMPLETE" | "PARTIAL";
  /** On if any ECU said so; null when no ECU answered 01 01. */
  milOn: boolean | null;
  /** The ECUs' confirmed code counts added up; null when none answered. */
  confirmedCount: number | null;
  /** The engine's first. */
  statuses: EcuStatus[];
  codes: ScanCode[];
  freezeFrame: FreezeFrame | null;
  counters: ScanReading[];
  notes: string | null;
  /** Codes since the scan before it: null for the first scan, or when one of them couldn't read every list. */
  changes: { new: number; noLongerReported: number } | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * NEW: not in the previous scan; STILL_REPORTED: in both; NO_LONGER_REPORTED: in the previous
 * scan only. Absent from one scan never means repaired.
 */
export type DiagnosticCodeChange = "NEW" | "STILL_REPORTED" | "NO_LONGER_REPORTED";

export interface DiagnosticCodeComparison {
  code: string;
  change: DiagnosticCodeChange;
  /** How this scan reported it, or (no longer reported) how the previous one did. */
  kinds: DtcKind[];
  /** Scans up to this one that reported it. */
  timesSeen: number;
  /** Reported, then missing from a scan that read every list, then reported again. */
  recurring: boolean;
  /** Scans in a row, up to this one, that reported it: 2 or more is persistent. */
  streak: number;
  /** The latest repair logged for it between the previous scan and this one; null without one. */
  repair: DiagnosticRepair | null;
}

/** A service record linked to a code (Maintenance): work logged, never proof of a fix. */
export interface DiagnosticRepair {
  recordId: string;
  title: string;
  /** YYYY-MM-DD */
  serviceDate: string;
}

export interface DiagnosticScanDetail extends DiagnosticScan {
  comparison: {
    /** The latest earlier scan that read every code list. */
    previous: { id: string; scannedAt: string } | null;
    /** False when this scan couldn't read every list: no code is called "no longer reported". */
    complete: boolean;
    codes: DiagnosticCodeComparison[];
  };
}

/** `GET /vehicles/:vehicleId/diagnostic-codes`: every code the vehicle's scans reported. */
export interface DiagnosticCodeHistory {
  code: string;
  /** How the latest scan that reported it did. */
  kinds: DtcKind[];
  firstSeenAt: string;
  lastSeenAt: string;
  timesSeen: number;
  /** Reported by the latest scan. */
  inLatestScan: boolean;
  recurring: boolean;
  /** Latest scans in a row reporting it (0 when the latest doesn't). */
  streak: number;
  /** The latest repair logged for it, and what the scans after it said; null without one. */
  repair:
    | (DiagnosticRepair & {
        /** Scans after the repair that read every code list or reported the code. */
        scansSince: number;
        /** One of them reported it again. */
        reportedSince: boolean;
      })
    | null;
}
