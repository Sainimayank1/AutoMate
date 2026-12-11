import type {
  CreateDiagnosticScanInput,
  DiagnosticScan,
  UpdateDiagnosticScanValues,
} from "@automate/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { answer, DELETED_ON_DEVICE, keptOnDevice } from "@/lib/offline/save";

import {
  type CodeListParams,
  diagnosticsService,
  type ScanListParams,
} from "../services/diagnostics-service";

/** Query keys of the saved scans; the code library's key ("diagnostics", "dtc-library") stays apart. */
export const diagnosticsKeys = {
  vehicle: (vehicleId: string) => ["diagnostics", "vehicle", vehicleId] as const,
  scans: (vehicleId: string, params: ScanListParams) =>
    ["diagnostics", "vehicle", vehicleId, "scans", params] as const,
  scan: (vehicleId: string, id: string) =>
    ["diagnostics", "vehicle", vehicleId, "scan", id] as const,
  codes: (vehicleId: string, params: CodeListParams) =>
    ["diagnostics", "vehicle", vehicleId, "codes", params] as const,
};

/** Keeps the previous page while the next loads, never another vehicle's. */
const sameVehicle =
  (vehicleId: string) =>
  <T>(previous: T | undefined, query: { queryKey: readonly unknown[] } | undefined) =>
    query?.queryKey[2] === vehicleId ? previous : undefined;

export function useDiagnosticScans(vehicleId: string, params: ScanListParams = {}) {
  return useQuery({
    queryKey: diagnosticsKeys.scans(vehicleId, params),
    queryFn: () => diagnosticsService.scans(vehicleId, params),
    placeholderData: sameVehicle(vehicleId),
  });
}

export function useDiagnosticCodes(vehicleId: string, params: CodeListParams = {}) {
  return useQuery({
    queryKey: diagnosticsKeys.codes(vehicleId, params),
    queryFn: () => diagnosticsService.codes(vehicleId, params),
    placeholderData: sameVehicle(vehicleId),
  });
}

/**
 * The latest saved scan, its codes and those the history calls recurring: the health summaries'
 * data (Diagnostics overview, the vehicle page). The code query is the record form's too.
 */
export function useLatestScan(vehicleId: string) {
  const scans = useDiagnosticScans(vehicleId, { pageSize: 1 });
  const history = useDiagnosticCodes(vehicleId, { pageSize: 100 });
  const latest = scans.data?.items[0] ?? null;
  return {
    scans,
    latest,
    codes: [...new Set(latest?.codes.map(({ code }) => code))],
    recurring: (history.data?.items ?? [])
      .filter((item) => item.inLatestScan && item.recurring)
      .map(({ code }) => code),
  };
}

export function useDiagnosticScan(vehicleId: string, id: string) {
  return useQuery({
    queryKey: diagnosticsKeys.scan(vehicleId, id),
    queryFn: () => diagnosticsService.scan(vehicleId, id),
  });
}

export function useSaveScan(vehicleId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (values: CreateDiagnosticScanInput) =>
      answer(await diagnosticsService.save(vehicleId, values)),
    onSuccess: (scan) =>
      scan && queryClient.invalidateQueries({ queryKey: diagnosticsKeys.vehicle(vehicleId) }),
  });
}

export function useUpdateScan(vehicleId: string, id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (values: UpdateDiagnosticScanValues) =>
      answer(await diagnosticsService.update(vehicleId, id, values)),
    onSuccess: async (saved) => {
      if (keptOnDevice(saved)) return;
      await queryClient.invalidateQueries({ queryKey: diagnosticsKeys.vehicle(vehicleId) });
      toast.success("Notes saved.");
    },
  });
}

export function useDeleteScan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (scan: DiagnosticScan) => answer(await diagnosticsService.remove(scan)),
    onSuccess: async (result, scan) => {
      if (keptOnDevice(result, DELETED_ON_DEVICE)) return;
      queryClient.removeQueries({ queryKey: diagnosticsKeys.scan(scan.vehicleId, scan.id) });
      await queryClient.invalidateQueries({ queryKey: diagnosticsKeys.vehicle(scan.vehicleId) });
      toast.success("Scan deleted.");
    },
  });
}
