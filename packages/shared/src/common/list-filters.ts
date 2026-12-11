import { type Page, pageMeta, type PaginationQuery } from "../api/pagination.js";
import {
  type DocumentListQuery,
  DocumentState,
  EXPIRING_DAYS,
  type VehicleDocument,
} from "../documents/document.schema.js";
import {
  type Expense,
  type ExpenseListQuery,
  ExpenseSort,
  fromPaise,
  toPaise,
} from "../expenses/expense.schema.js";
import type { FuelEntry, FuelEntryListQuery } from "../fuel/fuel.schema.js";
import { maintenanceCategoryName } from "../maintenance/maintenance-categories.js";
import type {
  ServiceRecord,
  ServiceRecordFilters,
  ServiceRecordSummary,
} from "../maintenance/maintenance.schema.js";
import { type Trip, type TripFilters, TripSort, type TripSummary } from "../trips/trip.schema.js";

/**
 * The filters and order of five lists, for a client filtering its full copy of one offline
 * (docs/architecture/offline.md §5). The API filters in the database; these must give the same
 * rows in the same order, which apps/api/test/list-filters.e2e-spec.ts checks against it. Fuel's
 * list is filtered with these on the server as well.
 */

type Order<T> = (a: T, b: T) => number;

const compare = <V extends string | number>(a: V, b: V) => (a < b ? -1 : a > b ? 1 : 0);
/** Ascending on one field; `-1` reverses it. Nulls go last ascending and first descending, as in SQL. */
const on =
  <T, V extends string | number>(field: (row: T) => V | null, direction: 1 | -1 = 1): Order<T> =>
  (a, b) => {
    const [x, y] = [field(a), field(b)];
    if (x === null || y === null) return x === y ? 0 : (x === null ? 1 : -1) * direction;
    return compare(x, y) * direction;
  };
/** Like `on`, with the nulls placed explicitly (`NULLS FIRST` / `NULLS LAST`). */
const nulls =
  <T, V extends string | number>(
    field: (row: T) => V | null,
    direction: 1 | -1,
    place: "first" | "last",
  ): Order<T> =>
  (a, b) => {
    const [x, y] = [field(a), field(b)];
    if (x === null || y === null)
      return x === y ? 0 : (x === null) === (place === "first") ? -1 : 1;
    return compare(x, y) * direction;
  };
const by =
  <T>(...orders: Order<T>[]): Order<T> =>
  (a, b) => {
    for (const order of orders) {
      const result = order(a, b);
      if (result) return result;
    }
    return 0;
  };

/** Case-insensitive "contains", as the API's `mode: "insensitive"`. */
const finds = (search: string | undefined) => {
  const needle = search?.toLowerCase();
  return needle
    ? (texts: (string | null | undefined)[]) =>
        texts.some((text) => text?.toLowerCase().includes(needle))
    : null;
};
/** Signed decimal money → paise (refund rows may be negative). */
const paise = (amount: string) =>
  amount.startsWith("-") ? -toPaise(amount.slice(1)) : toPaise(amount);
/** One-decimal distances → tenths of a km. */
const tenths = (km: string) => Math.round(Number(km) * 10);

/** One page of rows already filtered and in order. */
export function pageOf<T>(rows: T[], { page, pageSize }: PaginationQuery): Page<T> {
  return {
    items: rows.slice((page - 1) * pageSize, page * pageSize),
    meta: pageMeta({ page, pageSize }, rows.length),
  };
}

// ---- fuel: the vehicle's history, newest first (the order the copy already has)

export function matchesFuelEntry(
  entry: Pick<FuelEntry, "isFullTank" | "stationName" | "location" | "notes" | "fuelType">,
  { tank, search }: Pick<FuelEntryListQuery, "tank" | "search">,
) {
  const text = finds(search);
  return (
    (!tank || entry.isFullTank === (tank === "full")) &&
    (!text || text([entry.stationName, entry.location, entry.notes, entry.fuelType]))
  );
}

// ---- expenses: every vehicle's, or one's

const EXPENSE_ORDER: Record<ExpenseSort, Order<Expense>> = {
  [ExpenseSort.DATE_DESC]: by(
    on((e) => e.date, -1),
    on((e) => e.createdAt, -1),
    on((e) => e.id, -1),
  ),
  [ExpenseSort.DATE_ASC]: by(
    on((e) => e.date),
    on((e) => e.createdAt),
    on((e) => e.id),
  ),
  [ExpenseSort.AMOUNT_DESC]: by(
    on((e) => paise(e.amount), -1),
    on((e) => e.date, -1),
    on((e) => e.id, -1),
  ),
  [ExpenseSort.AMOUNT_ASC]: by(
    on((e) => paise(e.amount)),
    on((e) => e.date, -1),
    on((e) => e.id),
  ),
};

export function filterExpenses(
  rows: Expense[],
  query: Omit<ExpenseListQuery, "page" | "pageSize">,
) {
  const text = finds(query.search);
  const min = query.minAmount ? toPaise(query.minAmount) : null;
  const max = query.maxAmount ? toPaise(query.maxAmount) : null;
  return rows
    .filter(
      (e) =>
        (!query.vehicleId || e.vehicleId === query.vehicleId) &&
        (!query.categoryId ||
          e.category.id === query.categoryId ||
          e.subcategory?.id === query.categoryId) &&
        (!query.paymentMethod || e.paymentMethod === query.paymentMethod) &&
        (!query.source || e.source === query.source) &&
        (!query.kind || e.kind === query.kind) &&
        (!query.from || e.date >= query.from) &&
        (!query.to || e.date <= query.to) &&
        (min === null || paise(e.amount) >= min) &&
        (max === null || paise(e.amount) <= max) &&
        (!text || text([e.title, e.vendor, e.notes, e.description])),
    )
    .sort(EXPENSE_ORDER[query.sort]);
}

// ---- service records: one vehicle's

/** Newest first; undated readings last within a day. */
const RECORD_ORDER: Order<ServiceRecord> = by(
  on((r) => r.serviceDate, -1),
  nulls((r) => r.odometerKm, -1, "last"),
  on((r) => r.createdAt, -1),
  on((r) => r.id, -1),
);

export function filterServiceRecords(rows: ServiceRecord[], filters: ServiceRecordFilters) {
  const { scheduleId, search, from, to, group, type, providerId } = filters;
  const { minAmount, maxAmount, minKm, maxKm } = filters;
  const text = finds(search);
  return rows
    .filter(
      (r) =>
        (!scheduleId || r.items.some((item) => item.scheduleId === scheduleId)) &&
        (!text ||
          text([r.title, r.description, r.notes, r.technician, r.provider?.name]) ||
          r.items.some((item) => text([item.name, item.partNumber])) ||
          text([maintenanceCategoryName(r.categoryKey)])) &&
        (!from || r.serviceDate >= from) &&
        (!to || r.serviceDate <= to) &&
        (!group || r.categoryKey.startsWith(`${group}.`)) &&
        (!type || r.type === type) &&
        (!providerId || r.provider?.id === providerId) &&
        (!minAmount || paise(r.totalAmount) >= toPaise(minAmount)) &&
        (!maxAmount || paise(r.totalAmount) <= toPaise(maxAmount)) &&
        (minKm == null || (r.odometerKm !== null && r.odometerKm >= minKm)) &&
        (maxKm == null || (r.odometerKm !== null && r.odometerKm <= maxKm)),
    )
    .sort(RECORD_ORDER);
}

export const summarizeServiceRecords = (rows: ServiceRecord[]): ServiceRecordSummary => ({
  count: rows.length,
  totalAmount: fromPaise(rows.reduce((sum, r) => sum + paise(r.totalAmount), 0)),
});

// ---- trips: every vehicle's completed trips, or one's

const NEWEST: Order<Trip> = by(
  on((t) => t.date, -1),
  nulls((t) => t.startTime, -1, "last"),
  on((t) => t.createdAt, -1),
  on((t) => t.id, -1),
);
const TRIP_ORDER: Record<TripSort, Order<Trip>> = {
  [TripSort.NEWEST]: NEWEST,
  [TripSort.OLDEST]: by(
    on((t) => t.date),
    nulls((t) => t.startTime, 1, "first"),
    on((t) => t.createdAt),
    on((t) => t.id),
  ),
  [TripSort.LONGEST]: by(
    on((t) => tenths(t.distanceKm), -1),
    NEWEST,
  ),
  [TripSort.SHORTEST]: by(
    on((t) => tenths(t.distanceKm)),
    NEWEST,
  ),
};

export function filterTrips(rows: Trip[], filters: TripFilters, sort: TripSort = TripSort.NEWEST) {
  const { vehicleId, search, from, to, categoryId, method, minKm, maxKm } = filters;
  const text = finds(search);
  const origin = finds(filters.origin);
  const destination = finds(filters.destination);
  return rows
    .filter(
      (t) =>
        (!vehicleId || t.vehicleId === vehicleId) &&
        (!categoryId || t.category.id === categoryId) &&
        (!method || t.method === method) &&
        (!from || t.date >= from) &&
        (!to || t.date <= to) &&
        (!minKm || tenths(t.distanceKm) >= tenths(minKm)) &&
        (!maxKm || tenths(t.distanceKm) <= tenths(maxKm)) &&
        (!origin || origin([t.origin])) &&
        (!destination || destination([t.destination])) &&
        (!text || text([t.title, t.origin, t.destination, t.notes])),
    )
    .sort(TRIP_ORDER[sort]);
}

export const summarizeTrips = (rows: Trip[]): TripSummary => {
  const total = rows.reduce((sum, t) => sum + tenths(t.distanceKm), 0);
  return { trips: rows.length, distanceKm: `${Math.floor(total / 10)}.${total % 10}` };
};

// ---- documents: the account's, or one vehicle's

/** Expired before today, expiring within EXPIRING_DAYS (today included), else valid. */
export function documentState(
  expiryDate: string | null,
  today: string,
): { state: DocumentState; daysLeft: number | null } {
  if (!expiryDate) return { state: DocumentState.NO_EXPIRY, daysLeft: null };
  const daysLeft = Math.round((Date.parse(expiryDate) - Date.parse(today)) / 86_400_000);
  return {
    state:
      daysLeft < 0
        ? DocumentState.EXPIRED
        : daysLeft <= EXPIRING_DAYS
          ? DocumentState.EXPIRING
          : DocumentState.VALID,
    daysLeft,
  };
}

/** Expired and soonest to expire first, papers without an expiry last. */
const DOCUMENT_ORDER: Order<VehicleDocument> = by(
  on((d) => d.expiryDate),
  on((d) => d.name),
  on((d) => d.id),
);

/** States are worked out again for `today`: a copy from last week may have changed since. */
export function filterDocuments(
  rows: VehicleDocument[],
  query: Pick<DocumentListQuery, "vehicleId" | "type" | "state" | "search">,
  today: string,
) {
  const text = finds(query.search?.trim());
  return rows
    .map((d) => ({ ...d, ...documentState(d.expiryDate, today) }))
    .filter(
      (d) =>
        (!query.vehicleId || d.vehicleId === query.vehicleId) &&
        (!query.type || d.type === query.type) &&
        (!query.state || d.state === query.state) &&
        (!text || text([d.name, d.number, d.issuer])),
    )
    .sort(DOCUMENT_ORDER);
}
