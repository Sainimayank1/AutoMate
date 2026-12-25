import type {
  BulkCreateSchedulesValues,
  ComponentListQuery,
  CreateComponentValues,
  CreateInspectionValues,
  CreateProviderValues,
  CreateScheduleValues,
  CreateServiceRecordValues,
  InspectComponentValues,
  Inspection,
  InspectionListQuery,
  MaintenanceAnalytics,
  MaintenanceAnalyticsQuery,
  MaintenanceOverview,
  MaintenanceOverviewQuery,
  MaintenancePlanSummary,
  MaintenanceProvider,
  MaintenanceSchedule,
  PaginationQuery,
  ProviderListQuery,
  ProviderProfile,
  RemoveComponentValues,
  ReplaceComponentValues,
  ScheduleListQuery,
  ServiceRecord,
  ServiceRecordFilters,
  ServiceRecordListQuery,
  ServiceRecordSummary,
  UpdateComponentValues,
  UpdateInspectionValues,
  UpdateProviderValues,
  UpdateScheduleValues,
  UpdateServiceRecordValues,
  VehicleComponent,
  VehicleComponentDetail,
} from "@automate/shared";
import {
  updateComponentSchema,
  updateInspectionSchema,
  updateProviderSchema,
  updateScheduleSchema,
  updateServiceRecordSchema,
} from "@automate/shared";

import { request, requestAllPages, requestPage } from "@/lib/api-client";
import { editable, saveAction, saveCreate, saveDelete, saveEdit, seenIn } from "@/lib/offline/save";

const schedules = (vehicleId: string) => `/vehicles/${vehicleId}/maintenance-schedules`;

const records = (vehicleId: string) => `/vehicles/${vehicleId}/service-records`;
/** How a queued service record is listed in "Waiting to sync". */
const serviceRecord = (vehicleId: string, title: string | undefined) => ({
  entity: "service-record",
  url: records(vehicleId),
  label: title ?? "Service record",
  refs: [vehicleId],
});
const components = (vehicleId: string) => `/vehicles/${vehicleId}/components`;
const inspections = (vehicleId: string) => `/vehicles/${vehicleId}/inspections`;
/** How a queued schedule or inspection is listed in "Waiting to sync"; `id` for one that exists. */
const schedule = (vehicleId: string, name: string | undefined, id?: string) => ({
  entity: "schedule",
  url: id ? `${schedules(vehicleId)}/${id}` : schedules(vehicleId),
  label: name ?? "Schedule",
  refs: [vehicleId],
});
const inspection = (vehicleId: string, title: string | undefined, id?: string) => ({
  entity: "inspection",
  url: id ? `${inspections(vehicleId)}/${id}` : inspections(vehicleId),
  label: title ?? "Inspection",
  refs: [vehicleId],
});
const PROVIDERS = "/maintenance-providers";
const part = (vehicleId: string, name: string | undefined, id?: string) => ({
  entity: "part",
  url: id ? `${components(vehicleId)}/${id}` : components(vehicleId),
  label: name ?? "Component",
  refs: id ? [vehicleId, id] : [vehicleId],
});
/** An action on a part (inspect, replace, remove): its own URL under the part. */
const onPart = (vehicleId: string, id: string, action: string, verb: string) => {
  const seen = seenIn<VehicleComponent>(["maintenance", vehicleId], id);
  return {
    ...part(vehicleId, seen?.name, id),
    url: `${components(vehicleId)}/${id}/${action}`,
    verb,
  };
};
const workshop = (name: string | undefined, id?: string) => ({
  entity: "workshop",
  url: id ? `${PROVIDERS}/${id}` : PROVIDERS,
  label: name ?? "Workshop",
});

export type ScheduleListParams = Partial<ScheduleListQuery>;
export type RecordListParams = Partial<ServiceRecordListQuery>;
export type RecordFilterParams = Partial<ServiceRecordFilters>;
export type ComponentListParams = Partial<ComponentListQuery>;
export type InspectionListParams = Partial<InspectionListQuery>;
export type WorkshopListParams = Partial<ProviderListQuery>;
export type PageParams = Partial<PaginationQuery>;
export type OverviewParams = Partial<MaintenanceOverviewQuery>;

/** Maintenance endpoints, nested under the vehicle. Every call is scoped to the signed-in user. */
export const maintenanceService = {
  overview: (vehicleId: string, params: OverviewParams = {}) =>
    request<MaintenanceOverview>({ url: `/vehicles/${vehicleId}/maintenance-overview`, params }),
  /** One page, most urgent first. */
  list: (vehicleId: string, params: ScheduleListParams = {}) =>
    requestPage<MaintenanceSchedule>({ url: schedules(vehicleId), params }),
  get: (vehicleId: string, id: string) =>
    request<MaintenanceSchedule>({ url: `${schedules(vehicleId)}/${id}` }),
  analytics: (vehicleId: string, period: MaintenanceAnalyticsQuery["period"]) =>
    request<MaintenanceAnalytics>({
      url: `/vehicles/${vehicleId}/maintenance-analytics`,
      params: { period },
    }),
  plan: (vehicleId: string) =>
    request<MaintenancePlanSummary>({ url: `/vehicles/${vehicleId}/maintenance-plan` }),
  /** All or none: each gets its id here, so a replayed set is added once (the first id says). */
  createMany: (vehicleId: string, { schedules: list }: BulkCreateSchedulesValues) => {
    const withIds = list.map((item) => ({ ...item, id: item.id ?? crypto.randomUUID() }));
    return saveAction<MaintenanceSchedule[]>(
      {
        ...schedule(vehicleId, `${withIds.length} schedule${withIds.length === 1 ? "" : "s"}`),
        id: withIds[0]!.id,
        url: `${schedules(vehicleId)}/bulk`,
        verb: "New",
      },
      { schedules: withIds },
    );
  },
  /** Schedules and inspections wait on the device when the API doesn't answer (offline.md §8). */
  create: (vehicleId: string, values: CreateScheduleValues) =>
    saveCreate<MaintenanceSchedule>(schedule(vehicleId, values.name), values),
  /** `seen`: the schedule as the page loaded it. */
  update: (
    vehicleId: string,
    id: string,
    values: UpdateScheduleValues,
    seen?: MaintenanceSchedule,
  ) =>
    saveEdit<MaintenanceSchedule>(
      { ...schedule(vehicleId, values.name ?? seen?.name, id), id },
      values,
      seen,
    ),
  /** Pausing twice changes nothing, so it needs no version. */
  setPaused: ({ vehicleId, name, id }: MaintenanceSchedule, paused: boolean) => {
    const target = schedule(vehicleId, name, id);
    return saveAction<MaintenanceSchedule>({
      ...target,
      id,
      url: `${target.url}/${paused ? "pause" : "resume"}`,
      verb: paused ? "Paused" : "Resumed",
    });
  },
  remove: (seen: MaintenanceSchedule) =>
    saveDelete(
      { ...schedule(seen.vehicleId, seen.name, seen.id), id: seen.id },
      seen,
      editable(updateScheduleSchema),
    ),
  records: (vehicleId: string, params: RecordListParams = {}) =>
    requestPage<ServiceRecord>({ url: records(vehicleId), params }),
  recordSummary: (vehicleId: string, params: RecordFilterParams = {}) =>
    request<ServiceRecordSummary>({ url: `${records(vehicleId)}/summary`, params }),
  record: (vehicleId: string, id: string) =>
    request<ServiceRecord>({ url: `${records(vehicleId)}/${id}` }),
  /** These three wait on the device when the API doesn't answer (offline.md §7). */
  createRecord: (vehicleId: string, values: CreateServiceRecordValues) =>
    saveCreate<ServiceRecord>(serviceRecord(vehicleId, values.title), values),
  /** `seen`: the record as the page loaded it. */
  updateRecord: (
    vehicleId: string,
    id: string,
    values: UpdateServiceRecordValues,
    seen?: ServiceRecord,
  ) => {
    const target = serviceRecord(vehicleId, values.title ?? seen?.title);
    return saveEdit<ServiceRecord>({ ...target, id, url: `${target.url}/${id}` }, values, seen);
  },
  removeRecord: (record: ServiceRecord) => {
    const target = serviceRecord(record.vehicleId, record.title);
    return saveDelete(
      { ...target, id: record.id, url: `${target.url}/${record.id}` },
      record,
      editable(updateServiceRecordSchema),
    );
  },
  components: (vehicleId: string, params: ComponentListParams = {}) =>
    requestPage<VehicleComponent>({ url: components(vehicleId), params }),
  component: (vehicleId: string, id: string) =>
    request<VehicleComponentDetail>({ url: `${components(vehicleId)}/${id}` }),
  // Parts and workshops wait on the device too; inspect and replace carry their new record's id.
  createComponent: (vehicleId: string, values: CreateComponentValues) =>
    saveCreate<VehicleComponentDetail>(part(vehicleId, values.name), values),
  updateComponent: (
    vehicleId: string,
    id: string,
    values: UpdateComponentValues,
    seen = seenIn<VehicleComponent>(["maintenance", vehicleId], id),
  ) =>
    saveEdit<VehicleComponentDetail>(
      { ...part(vehicleId, values.name ?? seen?.name, id), id },
      values,
      seen,
    ),
  inspectComponent: (vehicleId: string, id: string, values: InspectComponentValues) =>
    saveCreate<VehicleComponentDetail>(onPart(vehicleId, id, "inspect", "Inspected"), values),
  replaceComponent: (vehicleId: string, id: string, values: ReplaceComponentValues) =>
    saveCreate<VehicleComponentDetail>(onPart(vehicleId, id, "replace", "Replaced"), values),
  retireComponent: (vehicleId: string, id: string, values: RemoveComponentValues) =>
    saveAction<VehicleComponentDetail>(
      { ...onPart(vehicleId, id, "remove", "Marked removed"), id },
      {
        ...values,
      },
    ),
  removeComponent: (seen: VehicleComponent) =>
    saveDelete(
      { ...part(seen.vehicleId, seen.name, seen.id), id: seen.id },
      seen,
      editable(updateComponentSchema),
    ),
  inspections: (vehicleId: string, params: InspectionListParams = {}) =>
    requestPage<Inspection>({ url: inspections(vehicleId), params }),
  inspection: (vehicleId: string, id: string) =>
    request<Inspection>({ url: `${inspections(vehicleId)}/${id}` }),
  createInspection: (vehicleId: string, values: CreateInspectionValues) =>
    saveCreate<Inspection>(inspection(vehicleId, values.title), values),
  updateInspection: (
    vehicleId: string,
    id: string,
    values: UpdateInspectionValues,
    seen?: Inspection,
  ) =>
    saveEdit<Inspection>(
      { ...inspection(vehicleId, values.title ?? seen?.title, id), id },
      values,
      seen,
    ),
  removeInspection: (seen: Inspection) =>
    saveDelete(
      { ...inspection(seen.vehicleId, seen.title, seen.id), id: seen.id },
      seen,
      editable(updateInspectionSchema),
    ),
  /** The user's workshops in use (suggestions for the forms; small, read whole). */
  providers: (vehicleId?: string) =>
    requestAllPages<MaintenanceProvider>({ url: PROVIDERS, params: { vehicleId } }),
  workshops: (params: WorkshopListParams = {}) =>
    requestPage<ProviderProfile>({ url: PROVIDERS, params }),
  workshop: (id: string) => request<ProviderProfile>({ url: `${PROVIDERS}/${id}` }),
  createWorkshop: (values: CreateProviderValues) =>
    saveCreate<ProviderProfile>(workshop(values.name), values),
  updateWorkshop: (id: string, values: UpdateProviderValues) => {
    const seen = seenIn<ProviderProfile>(["maintenance", "providers"], id);
    return saveEdit<ProviderProfile>(
      { ...workshop(values.name ?? seen?.name, id), id },
      values,
      seen,
    );
  },
  setWorkshopArchived: (seen: ProviderProfile, archived: boolean) =>
    saveAction<ProviderProfile>({
      ...workshop(seen.name, seen.id),
      id: seen.id,
      url: `${PROVIDERS}/${seen.id}/${archived ? "archive" : "restore"}`,
      verb: archived ? "Archived" : "Restored",
    }),
  removeWorkshop: (seen: ProviderProfile) =>
    saveDelete(
      { ...workshop(seen.name, seen.id), id: seen.id },
      seen,
      editable(updateProviderSchema),
    ),
  /** A workshop's visits across the user's vehicles, newest first. */
  workshopVisits: (id: string, params: PageParams = {}) =>
    requestPage<ServiceRecord>({ url: `${PROVIDERS}/${id}/service-records`, params }),
};
