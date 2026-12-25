import type { AttachmentOwner } from "@automate/shared";
import type { Request } from "express";
import { z } from "zod";

import type { PrismaService } from "@/database/prisma.service";

/** What a request is about, read from the database before its service runs. */
export interface AccessTarget {
  vehicleId: string;
  /** Who made the record(s) being acted on; undefined when no stored record is named. */
  authors?: (string | null)[];
  /** Files follow their record: `vehicle.update` becomes `expense.update` on a receipt. */
  area?: "expense" | "maintenance";
  /** The record's own words, for the activity history (a deleted one can't be read afterwards). */
  record?: { id: string | null; subject: string | null; amount: string | null };
}
/** Null: no vehicle named, or not one vehicle. The route then runs on the user's own data only. */
export type Locate = (request: Request, db: PrismaService) => Promise<AccessTarget | null>;

/** Guards run before the pipes validate, so ids are checked here; a bad one is left to the pipe. */
const uuid = (value: unknown) => z.uuid().safeParse(value).data ?? null;
const vehicle = (value: unknown): AccessTarget | null => {
  const vehicleId = uuid(value);
  return vehicleId ? { vehicleId } : null;
};

/** `:vehicleId` in the path (or another name). */
export const inPath =
  (param = "vehicleId"): Locate =>
  (request) =>
    Promise.resolve(vehicle(request.params[param]));

/** `?vehicleId=`: without it, a list covers the user's own vehicles. */
export const inQuery: Locate = (request) => Promise.resolve(vehicle(request.query.vehicleId));

type Body = { vehicleId?: unknown; ids?: unknown; owner?: unknown; ownerId?: unknown } | undefined;

/** `vehicleId` in the body. */
export const inBody: Locate = (request) =>
  Promise.resolve(vehicle((request.body as Body)?.vehicleId));

/** An expense for one vehicle; one split between several can only be between your own. */
export const inAllocation: Locate = (request) => {
  const { allocation } = (request.body ?? {}) as { allocation?: Record<string, unknown> };
  return Promise.resolve(allocation?.mode === "single" ? vehicle(allocation.vehicleId) : null);
};

const AUTHORED = { id: true, vehicleId: true, createdById: true } as const;
const OF_TRIP = { trip: { select: { vehicleId: true } } } as const;

/** Each kind of record: its vehicle, its author and what to call it. */
const READERS = {
  fuelEntry: (db: PrismaService, id: { in: string[] }) =>
    db.fuelEntry.findMany({
      where: { id },
      select: { ...AUTHORED, stationName: true, totalAmount: true },
    }),
  expense: (db: PrismaService, id: { in: string[] }) =>
    db.expense.findMany({ where: { id }, select: { ...AUTHORED, title: true, amount: true } }),
  recurringExpense: (db: PrismaService, id: { in: string[] }) =>
    db.recurringExpense.findMany({
      where: { id },
      select: { ...AUTHORED, title: true, amount: true },
    }),
  expenseBudget: (db: PrismaService, id: { in: string[] }) =>
    db.expenseBudget.findMany({ where: { id }, select: { ...AUTHORED, amount: true } }),
  vehicleLoan: (db: PrismaService, id: { in: string[] }) =>
    db.vehicleLoan.findMany({ where: { id }, select: { ...AUTHORED, lender: true } }),
  document: (db: PrismaService, id: { in: string[] }) =>
    db.document.findMany({ where: { id }, select: { ...AUTHORED, name: true } }),
  maintenanceSchedule: (db: PrismaService, id: { in: string[] }) =>
    db.maintenanceSchedule.findMany({ where: { id }, select: { ...AUTHORED, name: true } }),
  serviceRecord: (db: PrismaService, id: { in: string[] }) =>
    db.serviceRecord.findMany({ where: { id }, select: { ...AUTHORED, title: true } }),
  vehicleComponent: (db: PrismaService, id: { in: string[] }) =>
    db.vehicleComponent.findMany({ where: { id }, select: { ...AUTHORED, name: true } }),
  inspection: (db: PrismaService, id: { in: string[] }) =>
    db.inspection.findMany({ where: { id }, select: { ...AUTHORED, kind: true } }),
  diagnosticScan: (db: PrismaService, id: { in: string[] }) =>
    db.diagnosticScan.findMany({ where: { id }, select: AUTHORED }),
  trip: (db: PrismaService, id: { in: string[] }) =>
    db.trip.findMany({
      where: { id },
      select: { ...AUTHORED, title: true, origin: true, destination: true },
    }),
  tripCost: (db: PrismaService, id: { in: string[] }) =>
    db.tripCost.findMany({
      where: { id },
      select: { id: true, createdById: true, amount: true, ...OF_TRIP },
    }),
};
export type RecordKind = keyof typeof READERS;

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value : null);

/** What to call a record in the history, from its row or from the API's own answer. */
export function describeRecord(value: unknown): { subject: string | null; amount: string | null } {
  const row = (value ?? {}) as Record<string, { toString(): string } | null | undefined>;
  const [from, to] = [text(row.origin), text(row.destination)];
  // A Decimal from the database, or its text in an answer.
  const amount = (row.amount ?? row.totalAmount)?.toString() ?? "";
  return {
    subject:
      text(row.title) ??
      text(row.name) ??
      text(row.stationName) ??
      text(row.lender) ??
      (from && to ? `${from} → ${to}` : null),
    amount: /^\d+(\.\d+)?$/.test(amount) ? amount : null,
  };
}

async function read(db: PrismaService, kind: RecordKind, ids: string[]) {
  const rows = (await READERS[kind](db, { in: ids })) as {
    id: string;
    createdById: string | null;
    vehicleId?: string | null;
    trip?: { vehicleId: string };
  }[];
  return rows.map((row) => ({ ...row, vehicleId: row.vehicleId ?? row.trip?.vehicleId ?? null }));
}

/** The record named in the path. */
export const ofRecord =
  (kind: RecordKind, param = "id"): Locate =>
  async (request, db) => {
    const id = uuid(request.params[param]);
    const row = id && (await read(db, kind, [id]))[0];
    if (!row || !row.vehicleId) return null;
    return {
      vehicleId: row.vehicleId,
      authors: [row.createdById],
      record: { id: row.id, ...describeRecord(row) },
    };
  };

/** `ids` in the body: one vehicle's records only, or the user's own data. */
export const ofRecords =
  (kind: RecordKind): Locate =>
  async (request, db) => {
    const ids = z
      .array(z.uuid())
      .max(1000)
      .safeParse((request.body as Body)?.ids).data;
    const rows = ids?.length ? await read(db, kind, ids) : [];
    const vehicleId = rows[0]?.vehicleId;
    if (!vehicleId || rows.some((row) => row.vehicleId !== vehicleId)) return null;
    return {
      vehicleId,
      authors: rows.map((row) => row.createdById),
      record: { id: null, subject: `${rows.length} records`, amount: null },
    };
  };

const ATTACHMENT_KINDS = {
  expense: "expense",
  "service-record": "serviceRecord",
  component: "vehicleComponent",
  inspection: "inspection",
} as const satisfies Partial<Record<AttachmentOwner, RecordKind>>;

/** The record a file is (or will be) on: `owner` and `ownerId` in the query or body. */
export const ofFileOwner: Locate = async (request, db) => {
  const { owner, ownerId } = (request.method === "GET" ? request.query : (request.body ?? {})) as {
    owner?: string;
    ownerId?: unknown;
  };
  const id = uuid(ownerId);
  if (!id) return null;
  if (owner === "vehicle") return { vehicleId: id };
  const kind = ATTACHMENT_KINDS[owner as keyof typeof ATTACHMENT_KINDS];
  const row = kind && (await read(db, kind, [id]))[0];
  if (!row?.vehicleId) return null;
  return {
    vehicleId: row.vehicleId,
    authors: [row.createdById],
    area: kind === "expense" ? "expense" : "maintenance",
  };
};

/** The record an attachment in the path belongs to. */
export const ofFile =
  (param: string): Locate =>
  async (request, db) => {
    const id = uuid(request.params[param]);
    const parent = { select: { vehicleId: true, createdById: true } } as const;
    const file =
      id &&
      (await db.attachment.findUnique({
        where: { id },
        select: {
          vehicleId: true,
          expense: parent,
          serviceRecord: parent,
          component: parent,
          inspection: parent,
        },
      }));
    if (!file) return null;
    if (file.vehicleId) return { vehicleId: file.vehicleId };
    const on = file.expense ?? file.serviceRecord ?? file.component ?? file.inspection;
    return (
      on && {
        vehicleId: on.vehicleId,
        authors: [on.createdById],
        area: file.expense ? "expense" : "maintenance",
      }
    );
  };
