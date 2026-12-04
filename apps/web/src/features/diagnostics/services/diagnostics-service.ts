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

const scans = (vehicleId: string) => `/vehicles/${vehicleId}/diagnostic-scans`;

export type ScanListParams = Partial<DiagnosticScanListQuery>;
export type CodeListParams = Partial<PaginationQuery>;

/** Saved fault code scans, nested under the vehicle. The car itself is read on this device. */
export const diagnosticsService = {
  scans: (vehicleId: string, params: ScanListParams = {}) =>
    requestPage<DiagnosticScan>({ url: scans(vehicleId), params }),
  scan: (vehicleId: string, id: string) =>
    request<DiagnosticScanDetail>({ url: `${scans(vehicleId)}/${id}` }),
  save: (vehicleId: string, values: CreateDiagnosticScanInput) =>
    request<DiagnosticScanDetail>({ method: "POST", url: scans(vehicleId), data: values }),
  update: (vehicleId: string, id: string, values: UpdateDiagnosticScanValues) =>
    request<DiagnosticScanDetail>({
      method: "PATCH",
      url: `${scans(vehicleId)}/${id}`,
      data: values,
    }),
  remove: (vehicleId: string, id: string) =>
    request<void>({ method: "DELETE", url: `${scans(vehicleId)}/${id}` }),
  codes: (vehicleId: string, params: CodeListParams = {}) =>
    requestPage<DiagnosticCodeHistory>({ url: `/vehicles/${vehicleId}/diagnostic-codes`, params }),
};
