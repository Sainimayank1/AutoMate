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
import { updateTripCostSchema, updateTripSchema } from "@automate/shared";

import { request, requestAllPages, requestPage } from "@/lib/api-client";
import { editable, saveCreate, saveDelete, saveEdit } from "@/lib/offline/save";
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
  bulk: (values: TripBulkValues) =>
    request<{ count: number }>({ method: "POST", url: "/trips/bulk", data: values }),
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
  createPlan: (values: CreateTripPlanValues) =>
    request<TripPlan>({ method: "POST", url: PLANS, data: values }),
  updatePlan: (id: string, values: UpdateTripPlanValues) =>
    request<TripPlan>({ method: "PATCH", url: `${PLANS}/${id}`, data: values }),
  setPlanCancelled: (id: string, cancelled: boolean) =>
    request<TripPlan>({
      method: "POST",
      url: `${PLANS}/${id}/${cancelled ? "cancel" : "restore"}`,
    }),
  removePlan: (id: string) => request<void>({ method: "DELETE", url: `${PLANS}/${id}` }),
  /** The plan happened: it becomes a trip (same id) with what actually happened. */
  completePlan: (id: string, values: CompleteTripPlanValues) =>
    request<Trip>({ method: "POST", url: `${PLANS}/${id}/complete`, data: values }),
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
  linkFuel: (tripId: string, fuelEntryId: string) =>
    request<void>({ method: "POST", url: `/trips/${tripId}/fuel-entries`, data: { fuelEntryId } }),
  unlinkFuel: (tripId: string, fuelEntryId: string) =>
    request<void>({ method: "DELETE", url: `/trips/${tripId}/fuel-entries/${fuelEntryId}` }),
  /** A trip's photos and receipts (up to 20; read whole). */
  attachments: (tripId: string) =>
    requestAllPages<TripAttachment>({ url: `/trips/${tripId}/attachments` }),
  attachmentLink: (tripId: string, id: string) =>
    request<FileLink>({ url: `/trips/${tripId}/attachments/${id}/link` }),
  removeAttachment: (tripId: string, id: string) =>
    request<void>({ method: "DELETE", url: `/trips/${tripId}/attachments/${id}` }),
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
  categories: () => requestAllPages<TripCategory>({ url: CATEGORIES }),
  createCategory: (values: TripCategoryValues) =>
    request<TripCategory>({ method: "POST", url: CATEGORIES, data: values }),
  renameCategory: (id: string, values: TripCategoryValues) =>
    request<TripCategory>({ method: "PATCH", url: `${CATEGORIES}/${id}`, data: values }),
  setCategoryArchived: (id: string, archived: boolean) =>
    request<TripCategory>({
      method: "POST",
      url: `${CATEGORIES}/${id}/${archived ? "archive" : "restore"}`,
    }),
};
