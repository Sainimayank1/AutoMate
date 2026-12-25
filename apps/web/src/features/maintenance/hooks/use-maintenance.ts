import type {
  BulkCreateSchedulesValues,
  CreateComponentValues,
  CreateInspectionValues,
  CreateProviderValues,
  CreateScheduleValues,
  CreateServiceRecordValues,
  InspectComponentValues,
  Inspection,
  MaintenanceAnalyticsQuery,
  MaintenanceSchedule,
  Page,
  ProviderProfile,
  RemoveComponentValues,
  ReplaceComponentValues,
  ServiceRecord,
  UpdateComponentValues,
  UpdateInspectionValues,
  UpdateProviderValues,
  UpdateScheduleValues,
  UpdateServiceRecordValues,
  VehicleComponent,
} from "@automate/shared";
import {
  filterServiceRecords,
  pageOf,
  ReportingPeriod,
  serviceRecordFiltersSchema,
  serviceRecordListQuerySchema,
  summarizeServiceRecords,
} from "@automate/shared";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { dashboardKeys } from "@/features/dashboard/hooks/use-dashboard";
import { diagnosticsKeys } from "@/features/diagnostics/hooks/use-diagnostic-scans";
import { expenseKeys } from "@/features/expenses/hooks/use-expenses";
import { vehicleKeys } from "@/features/garage/hooks/use-vehicles";
import { maintenanceKeys } from "@/features/maintenance/hooks/maintenance-keys";
import type {
  ComponentListParams,
  InspectionListParams,
  OverviewParams,
  PageParams,
  RecordFilterParams,
  RecordListParams,
  ScheduleListParams,
  WorkshopListParams,
} from "@/features/maintenance/services/maintenance-service";
import { maintenanceService } from "@/features/maintenance/services/maintenance-service";
import { useSharedVehicleId } from "@/hooks/use-can";
import { answerFrom, offlineCopyQuery } from "@/lib/offline/local-lists";
import { answer, DELETED_ON_DEVICE, keptOnDevice } from "@/lib/offline/save";
import { seedOffline } from "@/lib/offline/seed";

/** `vehicleId` may be empty while the garage loads. */
export const maintenanceOverviewQuery = (vehicleId: string, params: OverviewParams = {}) =>
  queryOptions({
    queryKey: maintenanceKeys.overview(vehicleId, params),
    queryFn: () => maintenanceService.overview(vehicleId, params),
  });

/** The overview page's first period: the warm-up keeps that view for offline (offline.md §5). */
export const OVERVIEW_PERIOD = ReportingPeriod.LAST_12_MONTHS;

export function useMaintenanceOverview(vehicleId: string | undefined, params: OverviewParams = {}) {
  return useQuery({
    ...maintenanceOverviewQuery(vehicleId ?? "", params),
    enabled: !!vehicleId,
    // Changing the period keeps the page on screen, but never shows another vehicle's.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === vehicleId ? previous : undefined,
  });
}

export function useMaintenanceAnalytics(
  vehicleId: string | undefined,
  period: MaintenanceAnalyticsQuery["period"],
) {
  return useQuery({
    queryKey: maintenanceKeys.analytics(vehicleId ?? "", period),
    queryFn: () => maintenanceService.analytics(vehicleId!, period),
    enabled: !!vehicleId,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === vehicleId ? previous : undefined,
  });
}

export function usePlanSummary(vehicleId: string | undefined) {
  return useQuery({
    queryKey: maintenanceKeys.plan(vehicleId ?? ""),
    queryFn: () => maintenanceService.plan(vehicleId!),
    enabled: !!vehicleId,
  });
}

export function useSchedules(vehicleId: string | undefined, params: ScheduleListParams = {}) {
  return useQuery({
    queryKey: maintenanceKeys.list(vehicleId ?? "", params),
    queryFn: () => maintenanceService.list(vehicleId!, params),
    enabled: !!vehicleId,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === vehicleId ? previous : undefined,
  });
}

export function useSchedule(vehicleId: string, id: string, enabled = true) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: maintenanceKeys.detail(vehicleId, id),
    queryFn: () => maintenanceService.get(vehicleId, id),
    enabled: enabled && !!vehicleId && !!id,
    ...seedOffline<MaintenanceSchedule>(queryClient, maintenanceKeys.lists(vehicleId), id),
    // Instant when opened from a list.
    placeholderData: () =>
      queryClient
        .getQueriesData<Page<MaintenanceSchedule>>({ queryKey: maintenanceKeys.lists(vehicleId) })
        .flatMap(([, page]) => page?.items ?? [])
        .find((schedule) => schedule.id === id),
  });
}

/**
 * Any schedule, component or inspection write changes the vehicle's maintenance views; a
 * workshop typed in may be new.
 */
function useSyncMaintenance() {
  const queryClient = useQueryClient();
  return (vehicleId: string) =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: maintenanceKeys.vehicle(vehicleId) }),
      queryClient.invalidateQueries({ queryKey: maintenanceKeys.providers }),
      // The dashboard's status panel lists due and overdue schedules.
      queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
    ]);
}

/**
 * A record write also completes schedules, keeps an expense and may raise the odometer: refresh
 * maintenance, every expense view, the vehicles and the dashboard.
 */
function useSyncRecords() {
  const queryClient = useQueryClient();
  return (vehicleId: string) =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: maintenanceKeys.vehicle(vehicleId) }),
      queryClient.invalidateQueries({ queryKey: maintenanceKeys.providers }),
      queryClient.invalidateQueries({ queryKey: expenseKeys.all }),
      queryClient.invalidateQueries({ queryKey: vehicleKeys.all }),
      queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
      // A record linked to fault codes shows as their repair in Diagnostics.
      queryClient.invalidateQueries({ queryKey: diagnosticsKeys.vehicle(vehicleId) }),
    ]);
}

/** Every service record of the vehicle's, kept for filtering offline (warm-up). */
export const recordsCopyQuery = (vehicleId: string) =>
  offlineCopyQuery(["service-records", vehicleId], (page) =>
    maintenanceService.records(vehicleId, page),
  );

export function useServiceRecords(vehicleId: string | undefined, params: RecordListParams = {}) {
  return useQuery({
    queryKey: maintenanceKeys.records(vehicleId ?? "", params),
    queryFn: () => maintenanceService.records(vehicleId!, params),
    meta: {
      offline: answerFrom(recordsCopyQuery(vehicleId ?? ""), (rows) => {
        const query = serviceRecordListQuerySchema.parse(params);
        return pageOf(filterServiceRecords(rows, query), query);
      }),
    },
    enabled: !!vehicleId,
    // Paging or filtering keeps the last page on screen, but never another vehicle's.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === vehicleId ? previous : undefined,
  });
}

export function useServiceRecordSummary(
  vehicleId: string | undefined,
  params: RecordFilterParams = {},
) {
  return useQuery({
    queryKey: maintenanceKeys.recordSummary(vehicleId ?? "", params),
    queryFn: () => maintenanceService.recordSummary(vehicleId!, params),
    meta: {
      offline: answerFrom(recordsCopyQuery(vehicleId ?? ""), (rows) =>
        summarizeServiceRecords(
          filterServiceRecords(rows, serviceRecordFiltersSchema.parse(params)),
        ),
      ),
    },
    enabled: !!vehicleId,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === vehicleId ? previous : undefined,
  });
}

export function useServiceRecord(vehicleId: string, id: string) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: maintenanceKeys.record(vehicleId, id),
    queryFn: () => maintenanceService.record(vehicleId, id),
    enabled: !!vehicleId && !!id,
    ...seedOffline<ServiceRecord>(
      queryClient,
      [...maintenanceKeys.vehicle(vehicleId), "records"],
      id,
    ),
  });
}

/** Yours, or with someone else's vehicle, its owner's. */
export function useProviders(vehicleId?: string) {
  const shared = useSharedVehicleId(vehicleId);
  return useQuery({
    queryKey: [...maintenanceKeys.providers, ...(shared ? ["of", shared] : [])],
    queryFn: () => maintenanceService.providers(shared),
  });
}

export function useCreateServiceRecord(vehicleId: string) {
  const sync = useSyncRecords();
  return useMutation({
    mutationFn: async (values: CreateServiceRecordValues) =>
      answer(await maintenanceService.createRecord(vehicleId, values)),
    onSuccess: async (record) => {
      if (keptOnDevice(record)) return;
      await sync(vehicleId);
      toast.success("Service record saved.");
    },
    onError: handledByForm,
  });
}

export function useUpdateServiceRecord(vehicleId: string, id: string) {
  const sync = useSyncRecords();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (values: UpdateServiceRecordValues) =>
      answer(
        await maintenanceService.updateRecord(
          vehicleId,
          id,
          values,
          queryClient.getQueryData<ServiceRecord>(maintenanceKeys.record(vehicleId, id)),
        ),
      ),
    onSuccess: async (record) => {
      if (keptOnDevice(record)) return;
      await sync(vehicleId);
      toast.success("Service record updated.");
    },
    onError: handledByForm,
  });
}

export function useDeleteServiceRecord() {
  const queryClient = useQueryClient();
  const sync = useSyncRecords();
  return useMutation({
    mutationFn: async (record: ServiceRecord) =>
      answer(await maintenanceService.removeRecord(record)),
    onSuccess: async (result, record) => {
      if (keptOnDevice(result, DELETED_ON_DEVICE)) return;
      queryClient.removeQueries({ queryKey: maintenanceKeys.record(record.vehicleId, record.id) });
      await sync(record.vehicleId);
      toast.success("Service record deleted.");
    },
  });
}

// The form shows errors inline (applyServerErrors), so these opt out of the global error toast.
const handledByForm = () => {};

export function useCreateSchedule(vehicleId: string) {
  const sync = useSyncMaintenance();
  return useMutation({
    mutationFn: async (values: CreateScheduleValues) =>
      answer(await maintenanceService.create(vehicleId, values)),
    onSuccess: async (schedule) => {
      if (keptOnDevice(schedule)) return;
      await sync(vehicleId);
      toast.success("Schedule added.");
    },
    onError: handledByForm,
  });
}

/** A reviewed template's schedules, all at once. */
export function useCreateSchedules(vehicleId: string) {
  const sync = useSyncMaintenance();
  return useMutation({
    mutationFn: async (values: BulkCreateSchedulesValues) =>
      answer(await maintenanceService.createMany(vehicleId, values)),
    onSuccess: async (made) => {
      if (keptOnDevice(made)) return;
      await sync(vehicleId);
      toast.success(`${made.length} schedule${made.length === 1 ? "" : "s"} added.`);
    },
  });
}

export function useUpdateSchedule(vehicleId: string, id: string) {
  const sync = useSyncMaintenance();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (values: UpdateScheduleValues) =>
      answer(
        await maintenanceService.update(
          vehicleId,
          id,
          values,
          queryClient.getQueryData<MaintenanceSchedule>(maintenanceKeys.detail(vehicleId, id)),
        ),
      ),
    onSuccess: async (schedule) => {
      if (keptOnDevice(schedule)) return;
      await sync(vehicleId);
      toast.success("Schedule updated.");
    },
    onError: handledByForm,
  });
}

export function usePauseSchedule() {
  const sync = useSyncMaintenance();
  return useMutation({
    mutationFn: async ({ schedule, paused }: { schedule: MaintenanceSchedule; paused: boolean }) =>
      answer(await maintenanceService.setPaused(schedule, paused)),
    onSuccess: async (saved, { schedule, paused }) => {
      if (keptOnDevice(saved)) return;
      await sync(schedule.vehicleId);
      toast.success(paused ? "Schedule paused." : "Schedule resumed.");
    },
  });
}

export function useDeleteSchedule() {
  const queryClient = useQueryClient();
  const sync = useSyncMaintenance();
  return useMutation({
    mutationFn: async (schedule: MaintenanceSchedule) =>
      answer(await maintenanceService.remove(schedule)),
    onSuccess: async (result, schedule) => {
      if (keptOnDevice(result, DELETED_ON_DEVICE)) return;
      queryClient.removeQueries({
        queryKey: maintenanceKeys.detail(schedule.vehicleId, schedule.id),
      });
      await sync(schedule.vehicleId);
      toast.success("Schedule deleted.");
    },
  });
}

export function useComponents(vehicleId: string | undefined, params: ComponentListParams = {}) {
  return useQuery({
    queryKey: maintenanceKeys.components(vehicleId ?? "", params),
    queryFn: () => maintenanceService.components(vehicleId!, params),
    enabled: !!vehicleId,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === vehicleId ? previous : undefined,
  });
}

export function useComponent(vehicleId: string, id: string) {
  return useQuery({
    queryKey: maintenanceKeys.component(vehicleId, id),
    queryFn: () => maintenanceService.component(vehicleId, id),
    enabled: !!vehicleId && !!id,
  });
}

export function useCreateComponent(vehicleId: string) {
  const sync = useSyncMaintenance();
  return useMutation({
    mutationFn: async (values: CreateComponentValues) =>
      answer(await maintenanceService.createComponent(vehicleId, values)),
    onSuccess: async (saved) => {
      if (keptOnDevice(saved)) return;
      await sync(vehicleId);
      toast.success("Component added.");
    },
    onError: handledByForm,
  });
}

export function useUpdateComponent(vehicleId: string, id: string) {
  const sync = useSyncMaintenance();
  return useMutation({
    mutationFn: async (values: UpdateComponentValues) =>
      answer(await maintenanceService.updateComponent(vehicleId, id, values)),
    onSuccess: async (saved) => {
      if (keptOnDevice(saved)) return;
      await sync(vehicleId);
      toast.success("Component updated.");
    },
    onError: handledByForm,
  });
}

export function useInspectComponent(vehicleId: string, id: string) {
  const sync = useSyncMaintenance();
  return useMutation({
    mutationFn: async (values: InspectComponentValues) =>
      answer(await maintenanceService.inspectComponent(vehicleId, id, values)),
    onSuccess: async (saved) => {
      if (keptOnDevice(saved)) return;
      await sync(vehicleId);
      toast.success("Inspection recorded.");
    },
    onError: handledByForm,
  });
}

/** A replacement is also a service record (expense, schedules, odometer): refresh like one. */
export function useReplaceComponent(vehicleId: string, id: string) {
  const sync = useSyncRecords();
  return useMutation({
    mutationFn: async (values: ReplaceComponentValues) =>
      answer(await maintenanceService.replaceComponent(vehicleId, id, values)),
    onSuccess: async (saved) => {
      if (keptOnDevice(saved)) return;
      await sync(vehicleId);
      toast.success("Component replaced.");
    },
    onError: handledByForm,
  });
}

export function useRetireComponent(vehicleId: string, id: string) {
  const sync = useSyncMaintenance();
  return useMutation({
    mutationFn: async (values: RemoveComponentValues) =>
      answer(await maintenanceService.retireComponent(vehicleId, id, values)),
    onSuccess: async (saved) => {
      if (keptOnDevice(saved)) return;
      await sync(vehicleId);
      toast.success("Component marked removed.");
    },
    onError: handledByForm,
  });
}

export function useDeleteComponent() {
  const queryClient = useQueryClient();
  const sync = useSyncMaintenance();
  return useMutation({
    mutationFn: async (part: VehicleComponent) =>
      answer(await maintenanceService.removeComponent(part)),
    onSuccess: async (result, part) => {
      if (keptOnDevice(result, DELETED_ON_DEVICE)) return;
      queryClient.removeQueries({ queryKey: maintenanceKeys.component(part.vehicleId, part.id) });
      await sync(part.vehicleId);
      toast.success("Component deleted.");
    },
  });
}

export function useInspections(vehicleId: string | undefined, params: InspectionListParams = {}) {
  return useQuery({
    queryKey: maintenanceKeys.inspections(vehicleId ?? "", params),
    queryFn: () => maintenanceService.inspections(vehicleId!, params),
    enabled: !!vehicleId,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === vehicleId ? previous : undefined,
  });
}

export function useInspection(vehicleId: string, id: string) {
  return useQuery({
    queryKey: maintenanceKeys.inspection(vehicleId, id),
    queryFn: () => maintenanceService.inspection(vehicleId, id),
    enabled: !!vehicleId && !!id,
  });
}

export function useCreateInspection(vehicleId: string) {
  const sync = useSyncMaintenance();
  return useMutation({
    mutationFn: async (values: CreateInspectionValues) =>
      answer(await maintenanceService.createInspection(vehicleId, values)),
    onSuccess: async (inspection) => {
      if (keptOnDevice(inspection)) return;
      await sync(vehicleId);
      toast.success("Inspection saved.");
    },
    onError: handledByForm,
  });
}

export function useUpdateInspection(vehicleId: string, id: string) {
  const sync = useSyncMaintenance();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (values: UpdateInspectionValues) =>
      answer(
        await maintenanceService.updateInspection(
          vehicleId,
          id,
          values,
          queryClient.getQueryData<Inspection>(maintenanceKeys.inspection(vehicleId, id)),
        ),
      ),
    onSuccess: async (inspection) => {
      if (keptOnDevice(inspection)) return;
      await sync(vehicleId);
      toast.success("Inspection updated.");
    },
    onError: handledByForm,
  });
}

export function useDeleteInspection() {
  const queryClient = useQueryClient();
  const sync = useSyncMaintenance();
  return useMutation({
    mutationFn: async (inspection: Inspection) =>
      answer(await maintenanceService.removeInspection(inspection)),
    onSuccess: async (result, inspection) => {
      if (keptOnDevice(result, DELETED_ON_DEVICE)) return;
      queryClient.removeQueries({
        queryKey: maintenanceKeys.inspection(inspection.vehicleId, inspection.id),
      });
      await sync(inspection.vehicleId);
      toast.success("Inspection deleted.");
    },
  });
}

export function useWorkshops(params: WorkshopListParams = {}) {
  return useQuery({
    queryKey: maintenanceKeys.workshops(params),
    queryFn: () => maintenanceService.workshops(params),
    placeholderData: (previous) => previous,
  });
}

export function useWorkshop(id: string) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: maintenanceKeys.workshop(id),
    queryFn: () => maintenanceService.workshop(id),
    enabled: !!id,
    ...seedOffline<ProviderProfile>(queryClient, [...maintenanceKeys.providers, "list"], id),
    // Instant when opened from a list.
    placeholderData: () =>
      queryClient
        .getQueriesData<Page<ProviderProfile>>({
          queryKey: [...maintenanceKeys.providers, "list"],
        })
        .flatMap(([, page]) => page?.items ?? [])
        .find((workshop) => workshop.id === id),
  });
}

export function useWorkshopVisits(id: string, params: PageParams = {}) {
  return useQuery({
    queryKey: maintenanceKeys.workshopVisits(id, params),
    queryFn: () => maintenanceService.workshopVisits(id, params),
    enabled: !!id,
    placeholderData: (previous) => previous,
  });
}

/** A workshop's name shows on its records: refresh all of maintenance. */
function useSyncWorkshops() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: maintenanceKeys.all });
}

export function useCreateWorkshop() {
  const sync = useSyncWorkshops();
  return useMutation({
    mutationFn: async (values: CreateProviderValues) =>
      answer(await maintenanceService.createWorkshop(values)),
    onSuccess: async (saved) => {
      if (keptOnDevice(saved)) return;
      await sync();
      toast.success("Workshop added.");
    },
    onError: handledByForm,
  });
}

export function useUpdateWorkshop(id: string) {
  const sync = useSyncWorkshops();
  return useMutation({
    mutationFn: async (values: UpdateProviderValues) =>
      answer(await maintenanceService.updateWorkshop(id, values)),
    onSuccess: async (saved) => {
      if (keptOnDevice(saved)) return;
      await sync();
      toast.success("Workshop updated.");
    },
    onError: handledByForm,
  });
}

export function useArchiveWorkshop() {
  const sync = useSyncWorkshops();
  return useMutation({
    mutationFn: ({ workshop, archived }: { workshop: ProviderProfile; archived: boolean }) =>
      maintenanceService.setWorkshopArchived(workshop, archived).then(answer),
    onSuccess: async (saved, { archived }) => {
      if (keptOnDevice(saved)) return;
      await sync();
      toast.success(archived ? "Workshop archived." : "Workshop restored.");
    },
  });
}

export function useDeleteWorkshop() {
  const queryClient = useQueryClient();
  const sync = useSyncWorkshops();
  return useMutation({
    mutationFn: async (workshop: ProviderProfile) =>
      answer(await maintenanceService.removeWorkshop(workshop)),
    onSuccess: async (result, workshop) => {
      if (keptOnDevice(result, DELETED_ON_DEVICE)) return;
      queryClient.removeQueries({ queryKey: maintenanceKeys.workshop(workshop.id) });
      await sync();
      toast.success("Workshop deleted.");
    },
  });
}
