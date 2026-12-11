import type {
  CreateDiagnosticScanInput,
  DiagnosticCodeHistory,
  DiagnosticScan,
  DiagnosticScanDetail,
  DiagnosticScanListQuery,
  PaginationQuery,
  UpdateDiagnosticScanValues,
} from "@automate/shared";

import { request, requestPage } from "@/lib/api-client";
import { saveCreate, saveDelete, saveEdit } from "@/lib/offline/save";
import { formatDate } from "@/utils/format";

const scans = (vehicleId: string) => `/vehicles/${vehicleId}/diagnostic-scans`;
/** How a queued change to a saved scan is listed in "Waiting to sync". */
const scan = (vehicleId: string, id: string, scannedAt?: string) => ({
  entity: "diagnostic-scan",
  id,
  url: `${scans(vehicleId)}/${id}`,
  label: scannedAt ? `Fault code scan · ${formatDate(scannedAt)}` : "Fault code scan",
  refs: [vehicleId],
});

export type ScanListParams = Partial<DiagnosticScanListQuery>;
export type CodeListParams = Partial<PaginationQuery>;

/** Saved fault code scans, nested under the vehicle. The car itself is read on this device. */
export const diagnosticsService = {
  scans: (vehicleId: string, params: ScanListParams = {}) =>
    requestPage<DiagnosticScan>({ url: scans(vehicleId), params }),
  scan: (vehicleId: string, id: string) =>
    request<DiagnosticScanDetail>({ url: `${scans(vehicleId)}/${id}` }),
  /** Waits on the device when the API doesn't answer (offline.md §7): scans happen in car parks. */
  save: (vehicleId: string, values: CreateDiagnosticScanInput) =>
    saveCreate<DiagnosticScanDetail>(
      {
        entity: "diagnostic-scan",
        url: scans(vehicleId),
        label: `Fault code scan · ${formatDate(values.scannedAt)}`,
        refs: [vehicleId],
      },
      values,
    ),
  /** Notes only, and scans carry no version: the latest notes win. */
  update: (vehicleId: string, id: string, values: UpdateDiagnosticScanValues, scannedAt?: string) =>
    saveEdit<DiagnosticScanDetail>(scan(vehicleId, id, scannedAt), values),
  remove: (seen: DiagnosticScan) => saveDelete(scan(seen.vehicleId, seen.id, seen.scannedAt)),
  codes: (vehicleId: string, params: CodeListParams = {}) =>
    requestPage<DiagnosticCodeHistory>({ url: `/vehicles/${vehicleId}/diagnostic-codes`, params }),
};
