import {
  diagnosticScanListQuerySchema,
  dtcCodeSchema,
  dtcSystem,
  loadDtcLibrary,
  paginationQuerySchema,
} from "@automate/shared";
import { z } from "zod";

import { DiagnosticsController } from "@/modules/diagnostics/diagnostics.controller";

import { defineTool, recordId, vehicleId } from "../server/mcp-tool";

const scope = "automate.diagnostics.read";

export const diagnosticsTools = [
  defineTool({
    name: "list_diagnostic_scans",
    title: "Saved OBD scans",
    description:
      "A vehicle's saved OBD scans, newest first (the first is the latest). They are past readings: AutoMate has no live connection to the vehicle.",
    scope,
    kind: "read",
    input: diagnosticScanListQuerySchema.extend({ vehicleId }),
    run: ({ vehicleId: vehicle, ...query }, call) =>
      call(
        DiagnosticsController,
        "list",
        { params: { vehicleId: vehicle }, query },
        (diagnostics, owner) => diagnostics.list(owner, vehicle, query),
      ),
  }),
  defineTool({
    name: "get_diagnostic_scan",
    title: "One OBD scan",
    description:
      "One saved scan: fault codes, the freeze frame recorded with a fault, counters, and what changed since the scan before.",
    scope,
    kind: "read",
    input: z.object({ vehicleId, id: recordId("scan") }),
    run: ({ vehicleId: vehicle, id }, call) =>
      call(
        DiagnosticsController,
        "get",
        { params: { vehicleId: vehicle, id } },
        (diagnostics, owner) => diagnostics.get(owner, vehicle, id),
      ),
  }),
  defineTool({
    name: "get_diagnostic_trouble_codes",
    title: "Fault code history",
    description:
      "Every fault code a vehicle's scans reported: first and last seen, whether it's in the latest scan, and repairs logged for it. A code missing from a scan is not proof of a repair.",
    scope,
    kind: "read",
    input: paginationQuerySchema.extend({ vehicleId }),
    run: ({ vehicleId: vehicle, ...query }, call) =>
      call(
        DiagnosticsController,
        "codes",
        { params: { vehicleId: vehicle }, query },
        (diagnostics, owner) => diagnostics.codes(owner, vehicle, query),
      ),
  }),
  defineTool({
    name: "get_diagnostic_code_details",
    title: "What a fault code means",
    description:
      "The standard title and common causes of a fault code such as P0301. Manufacturer codes are said to be unknown, never guessed.",
    scope,
    kind: "read",
    input: z.object({ code: dtcCodeSchema }),
    run: async ({ code }) => ({
      code,
      system: dtcSystem(code),
      ...(await loadDtcLibrary()).describe(code),
    }),
  }),
];
