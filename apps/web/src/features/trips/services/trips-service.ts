import type {
  CompleteTripPlanValues,
  CreateTripCostValues,
  CreateTripPlanValues,
  CreateTripUploadValues,
  CreateTripValues,
  FileLink,
  PaginationQuery,
  PlaceResult,
  RoutePoint,
  RouteResult,
  Trip,
  TripAnalytics,
  TripAnalyticsQuery,
  TripAttachment,
  TripBulkValues,
  TripCategory,
  TripCategoryValues,
  TripCost,
  TripCostListQuery,
  TripCostsSummary,
  TripCostSummaryQuery,
  TripFilters,
  TripFuelEntry,
  TripImportPreview,
  TripImportResult,
  TripImportValues,
  TripListQuery,
  TripOverview,
  TripOverviewQuery,
  TripPlan,
  TripPlanListQuery,
  TripSpending,
  TripSummary,
  UpdateTripCostValues,
  UpdateTripPlanValues,
  UpdateTripValues,
  UploadSlot,
} from "@automate/shared";
import { updateTripCostSchema, updateTripPlanSchema, updateTripSchema } from "@automate/shared";

import { request, requestAllPages, requestPage } from "@/lib/api-client";
import { editable, saveAction, saveCreate, saveDelete, saveEdit, seenIn } from "@/lib/offline/save";
import { formatCurrency, formatDate } from "@/utils/format";
import { shrinkImage } from "@/utils/image";

export type TripListParams = Partial<TripListQuery>;
export type TripCostListParams = Partial<TripCostListQuery>;
export type TripCostSummaryParams = Partial<TripCostSummaryQuery>;
export type TripFilterParams = Partial<TripFilters>;
export type TripOverviewParams = Partial<TripOverviewQuery>;
export type CategoryListParams = Partial<PaginationQuery>;
export type TripPlanListParams = Partial<TripPlanListQuery>;
export type TripAnalyticsParams = Partial<TripAnalyticsQuery>;

const CATEGORIES = "/trip-categories";
const PLANS = "/trip-plans";

type TripNames = { title?: string | null; origin?: string | null; destination?: string | null };
/** How a queued trip is listed in "Waiting to sync": as tripLabel names it, else by date. */
const trip = (names: TripNames, date: string | undefined, vehicleId: string | undefined) => ({
  entity: "trip",
  url: "/trips",
  label:
    names.title ||
    (names.origin && names.destination
      ? `${names.origin} → ${names.destination}`
      : names.destination || names.origin || (date ? `Trip · ${formatDate(date)}` : "Trip")),
  refs: vehicleId ? [vehicleId] : [],
});
/** How a queued plan is listed in "Waiting to sync"; `id` for one that exists. */
const plan = (
  names: TripNames,
  date: string | undefined,
  vehicleId: string | undefined,
  id?: string,
) => ({
  ...trip(names, date, vehicleId),
  entity: "trip-plan",
  url: id ? `${PLANS}/${id}` : PLANS,
});
const seenPlan = (id: string) => seenIn<TripPlan>(["trips", "plans"], id);

/** Linking a fill-up to a trip (or unlinking it): keyed by both, so each pair queues once. */
const fuelLink = (tripId: string, fuelEntryId: string, verb: string) => ({
  entity: "trip-cost",
  id: `${tripId}:${fuelEntryId}`,
  url: `/trips/${tripId}/fuel-entries`,
  label: "Fill-up",
  verb,
  refs: [tripId, fuelEntryId],
});
const tripType = (name: string | undefined, id?: string) => ({
  entity: "trip-type",
  url: id ? `${CATEGORIES}/${id}` : CATEGORIES,
  label: name ? `Trip type · ${name}` : "Trip type",
});

/** A queued cost waits for its trip; a 412 reads it back at /trip-costs/:id. */
const tripCost = (tripId: string, amount: string | undefined, id?: string) => ({
  entity: "trip-cost",
  url: `/trips/${tripId}/costs${id ? `/${id}` : ""}`,
  label: amount ? `Trip cost · ${formatCurrency(amount)}` : "Trip cost",
  refs: [tripId],
  ...(id ? { readUrl: `/trip-costs/${id}` } : {}),
});

/** Trips endpoints; every call is scoped to the signed-in user. */
export const tripsService = {
  overview: (params: TripOverviewParams) =>
    request<TripOverview>({ url: "/trips/overview", params }),
  analytics: (params: TripAnalyticsParams) =>
    request<TripAnalytics>({ url: "/trips/analytics", params }),
  list: (params: TripListParams = {}) => requestPage<Trip>({ url: "/trips", params }),
  /** Every trip matching the filters (export and report), read a page at a time. */
  all: (params: TripListParams = {}) => requestAllPages<Trip>({ url: "/trips", params }),
  previewImport: (values: TripImportValues) =>
    request<TripImportPreview>({ method: "POST", url: "/trips/import/preview", data: values }),
  importTrips: (values: TripImportValues) =>
    request<TripImportResult>({ method: "POST", url: "/trips/import", data: values }),
  /** The filtered history's count and distance (every page). */
  summary: (params: TripFilterParams = {}) =>
    request<TripSummary>({ url: "/trips/summary", params }),
  /** Waits on the device too; sent twice, trips deleted already count as done. */
  bulk: (values: TripBulkValues) =>
    saveAction<{ count: number }>(
      {
        entity: "trip",
        id: crypto.randomUUID(),
        url: "/trips/bulk",
        label: `${values.ids.length} ${values.ids.length === 1 ? "trip" : "trips"}`,
        verb: values.action === "delete" ? "Deleted" : "Moved",
        refs: values.ids,
      },
      { ...values },
    ),
  get: (id: string) => request<Trip>({ url: `/trips/${id}` }),
  /** These three wait on the device when the API doesn't answer (offline.md §7). */
  create: (values: CreateTripValues) =>
    saveCreate<Trip>(trip(values, values.date, values.vehicleId), values),
  /** `seen`: the trip as the page loaded it. */
  update: (id: string, values: UpdateTripValues, seen?: Trip) =>
    saveEdit<Trip>(
      {
        ...trip({ ...seen, ...values }, values.date ?? seen?.date, seen?.vehicleId),
        id,
        url: `/trips/${id}`,
      },
      values,
      seen,
    ),
  remove: (seen: Trip) =>
    saveDelete(
      { ...trip(seen, seen.date, seen.vehicleId), id: seen.id, url: `/trips/${seen.id}` },
      seen,
      editable(updateTripSchema),
    ),
  /** Planned trips: upcoming (soonest first) or cancelled. */
  plans: (params: TripPlanListParams = {}) => requestPage<TripPlan>({ url: PLANS, params }),
  plan: (id: string) => request<TripPlan>({ url: `${PLANS}/${id}` }),
  // Plans wait on the device too. A route is worked out by the API, so a routed plan keeps the
  // route it was given, and a new route needs a connection (the form asks for it online).
  createPlan: (values: CreateTripPlanValues) =>
    saveCreate<TripPlan>(plan(values, values.date, values.vehicleId), values),
  updatePlan: (id: string, values: UpdateTripPlanValues) => {
    const seen = seenPlan(id);
    return saveEdit<TripPlan>(
      { ...plan({ ...seen, ...values }, values.date ?? seen?.date, seen?.vehicleId, id), id },
      values,
      seen,
    );
  },
  /** Cancelling or restoring twice changes nothing more: no version needed. */
  setPlanCancelled: (id: string, cancelled: boolean) => {
    const seen = seenPlan(id);
    return saveAction<TripPlan>({
      ...plan(seen ?? {}, seen?.date, seen?.vehicleId, id),
      id,
      url: `${PLANS}/${id}/${cancelled ? "cancel" : "restore"}`,
      verb: cancelled ? "Cancelled" : "Restored",
    });
  },
  removePlan: (id: string) => {
    const seen = seenPlan(id);
    return saveDelete(
      { ...plan(seen ?? {}, seen?.date, seen?.vehicleId, id), id },
      seen,
      editable(updateTripPlanSchema),
    );
  },
  /** The plan happened: it becomes a trip (same id); sent twice, the API returns that trip. */
  completePlan: (id: string, values: CompleteTripPlanValues) => {
    const seen = seenPlan(id);
    return saveAction<Trip>(
      {
        ...plan(seen ?? {}, seen?.date, seen?.vehicleId, id),
        id,
        url: `${PLANS}/${id}/complete`,
        verb: "Done",
      },
      { ...values },
    );
  },
  /** Places for a typed search (explicit searches only: the provider forbids search-as-you-type). */
  searchPlaces: (query: string) =>
    request<PlaceResult[]>({ method: "POST", url: "/geocode/search", data: { query } }),
  calculateRoute: (points: RoutePoint[]) =>
    request<RouteResult>({ method: "POST", url: "/trips/routes/calculate", data: { points } }),
  /** A trip's costs (a handful; read whole). */
  costs: (tripId: string) => requestAllPages<TripCost>({ url: `/trips/${tripId}/costs` }),
  cost: (id: string) => request<TripCost>({ url: `/trip-costs/${id}` }),
  createCost: (tripId: string, values: CreateTripCostValues) =>
    saveCreate<TripCost>(tripCost(tripId, values.amount), values),
  updateCost: (tripId: string, id: string, values: UpdateTripCostValues, seen?: TripCost) =>
    saveEdit<TripCost>(
      { ...tripCost(tripId, values.amount ?? seen?.amount, id), id },
      values,
      seen,
    ),
  removeCost: (tripId: string, seen: TripCost) =>
    saveDelete(
      { ...tripCost(tripId, seen.amount, seen.id), id: seen.id },
      seen,
      editable(updateTripCostSchema),
    ),
  spending: (tripId: string) => request<TripSpending>({ url: `/trips/${tripId}/spending` }),
  fuelEntries: (tripId: string) =>
    requestAllPages<TripFuelEntry>({ url: `/trips/${tripId}/fuel-entries` }),
  fuelCandidates: (tripId: string) =>
    requestAllPages<TripFuelEntry>({ url: `/trips/${tripId}/fuel-candidates` }),
  // Linking twice links once; unlinking what's gone is done.
  linkFuel: (tripId: string, fuelEntryId: string) =>
    saveAction<void>(fuelLink(tripId, fuelEntryId, "Fill-up linked"), { fuelEntryId }),
  unlinkFuel: (tripId: string, fuelEntryId: string) =>
    saveDelete({
      ...fuelLink(tripId, fuelEntryId, "Fill-up unlinked"),
      url: `/trips/${tripId}/fuel-entries/${fuelEntryId}`,
    }),
  /** A trip's photos and receipts (up to 20; read whole). */
  attachments: (tripId: string) =>
    requestAllPages<TripAttachment>({ url: `/trips/${tripId}/attachments` }),
  attachmentLink: (tripId: string, id: string) =>
    request<FileLink>({ url: `/trips/${tripId}/attachments/${id}/link` }),
  removeAttachment: (tripId: string, id: string) =>
    saveDelete({
      entity: "trip-file",
      id,
      url: `/trips/${tripId}/attachments/${id}`,
      label: "Trip file",
      refs: [tripId],
    }),
  /** Announce, PUT straight to storage (no API credentials go there), confirm. */
  async uploadAttachment(tripId: string, original: File, costId?: string): Promise<TripAttachment> {
    // Big photos are downscaled first, as for documents (PDFs and HEIC go as they are).
    const file = await shrinkImage(original);
    const announced: CreateTripUploadValues = {
      fileName: file.name,
      contentType: file.type as CreateTripUploadValues["contentType"],
      size: file.size,
      ...(costId && { costId }),
    };
    const slot = await request<UploadSlot>({
      method: "POST",
      url: `/trips/${tripId}/attachments/uploads`,
      data: announced,
    });
    const put = await fetch(slot.url, { method: "PUT", headers: slot.headers, body: file });
    if (!put.ok) throw new Error("The upload didn't go through. Try again.");
    return request<TripAttachment>({
      method: "POST",
      url: `/trips/${tripId}/attachments/${slot.fileId}/confirm`,
    });
  },
  /** Costs across trips (the Costs tab), a page at a time. */
  allCosts: (params: TripCostListParams = {}) =>
    requestPage<TripCost>({ url: "/trip-costs", params }),
  costsSummary: (params: TripCostSummaryParams = {}) =>
    request<TripCostsSummary>({ url: "/trip-costs/summary", params }),
  /** The system types and the user's own (a handful; read whole). */
  categories: (vehicleId?: string) =>
    requestAllPages<TripCategory>({ url: CATEGORIES, params: { vehicleId } }),
  // Your own trip types wait on the device too; the latest name wins.
  createCategory: (values: TripCategoryValues) =>
    saveCreate<TripCategory>(tripType(values.name), values),
  renameCategory: (id: string, values: TripCategoryValues) =>
    saveEdit<TripCategory>({ ...tripType(values.name, id), id }, values),
  setCategoryArchived: (id: string, archived: boolean) =>
    saveAction<TripCategory>({
      ...tripType(undefined, id),
      id,
      url: `${CATEGORIES}/${id}/${archived ? "archive" : "restore"}`,
      verb: archived ? "Archived" : "Restored",
    }),
};
