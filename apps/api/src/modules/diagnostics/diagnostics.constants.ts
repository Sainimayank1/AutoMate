import { DIAGNOSTIC_TRANSPORTS, DTC_KINDS } from "@automate/shared";
import type { ApiResponseSchemaHost } from "@nestjs/swagger";

type Schema = ApiResponseSchemaHost["schema"];

const kinds: Schema = { type: "array", items: { type: "string", enum: [...DTC_KINDS] } };
const reading: Schema = {
  type: "object",
  properties: { pid: { type: "integer", example: 49 }, value: { type: "number", example: 1234 } },
};

/** OpenAPI shape of `DiagnosticScan` (@automate/shared). */
export const DIAGNOSTIC_SCAN_SCHEMA: Schema = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    vehicleId: { type: "string", format: "uuid" },
    scannedAt: { type: "string", format: "date-time" },
    transport: { type: "string", enum: [...DIAGNOSTIC_TRANSPORTS] },
    adapterName: { type: "string", nullable: true, example: "OBDLink CX" },
    adapterVersion: { type: "string", nullable: true, example: "ELM327 v1.5" },
    protocol: { type: "string", example: "6" },
    ecus: { type: "array", items: { type: "string", example: "7E8" } },
    supportedPids: { type: "array", items: { type: "integer" } },
    steps: {
      type: "object",
      description: "Each step's outcome: done, unsupported, or failed with its problem",
    },
    status: { type: "string", enum: ["COMPLETE", "PARTIAL"] },
    milOn: { type: "boolean", nullable: true },
    confirmedCount: { type: "integer", nullable: true },
    statuses: { type: "array", items: { type: "object" }, description: "Readiness per ECU" },
    codes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          code: { type: "string", example: "P0301" },
          kind: { type: "string", enum: [...DTC_KINDS] },
          ecu: { type: "string", example: "7E8" },
        },
      },
    },
    freezeFrame: {
      type: "object",
      nullable: true,
      properties: {
        code: { type: "string", example: "P0301" },
        ecu: { type: "string" },
        values: { type: "array", items: reading },
      },
    },
    counters: { type: "array", items: reading },
    notes: { type: "string", nullable: true },
    changes: {
      type: "object",
      nullable: true,
      properties: { new: { type: "integer" }, noLongerReported: { type: "integer" } },
    },
    createdAt: { type: "string", format: "date-time" },
    updatedAt: { type: "string", format: "date-time" },
  },
};

const record = {
  kinds,
  timesSeen: { type: "integer" },
  recurring: { type: "boolean" },
  streak: { type: "integer" },
} satisfies Record<string, Schema>;

/** OpenAPI shape of `DiagnosticScanDetail`: the scan and its comparison with the previous one. */
export const DIAGNOSTIC_SCAN_DETAIL_SCHEMA: Schema = {
  ...DIAGNOSTIC_SCAN_SCHEMA,
  properties: {
    ...DIAGNOSTIC_SCAN_SCHEMA.properties,
    comparison: {
      type: "object",
      properties: {
        previous: {
          type: "object",
          nullable: true,
          properties: {
            id: { type: "string", format: "uuid" },
            scannedAt: { type: "string", format: "date-time" },
          },
        },
        complete: { type: "boolean" },
        codes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              code: { type: "string", example: "P0420" },
              change: { type: "string", enum: ["NEW", "STILL_REPORTED", "NO_LONGER_REPORTED"] },
              ...record,
            },
          },
        },
      },
    },
  },
};

/** OpenAPI shape of `DiagnosticCodeHistory`. */
export const DIAGNOSTIC_CODE_SCHEMA: Schema = {
  type: "object",
  properties: {
    code: { type: "string", example: "P0301" },
    firstSeenAt: { type: "string", format: "date-time" },
    lastSeenAt: { type: "string", format: "date-time" },
    inLatestScan: { type: "boolean" },
    ...record,
  },
};
