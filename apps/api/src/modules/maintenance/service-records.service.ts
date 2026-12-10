import { randomUUID } from "node:crypto";

import {
  createServiceRecordSchema,
  type CreateServiceRecordValues,
  MAINTENANCE_CATEGORY_KEYS,
  maintenanceCategoryName,
  pageMeta,
  type PaginationQuery,
  type ServiceRecord,
  type ServiceRecordFilters,
  type ServiceRecordListQuery,
  type ServiceRecordSummary,
  serviceRecordTotal,
  type UpdateServiceRecordValues,
} from "@automate/shared";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { ZodValidationException } from "nestjs-zod";

import { pageArgs, Paginated } from "@/common/pagination/paginated";
import { literal } from "@/common/search";
import { assertUnchanged } from "@/common/sync/preconditions";
import { alreadyCreated } from "@/common/sync/replays";
import { PrismaService } from "@/database/prisma.service";
import { Prisma, type Vehicle } from "@/generated/prisma/client";
import { LinkedExpensesService } from "@/modules/expenses/linked-expenses.service";
import { OdometerHistoryService } from "@/modules/vehicles/odometer-history.service";
import { VehiclesService } from "@/modules/vehicles/vehicles.service";
import { RegionalService } from "@/regional/regional.service";

import { toDbDate } from "./maintenance.mapper";
import { toMaintenanceExpense } from "./maintenance-expense";
import {
  RECORD_INCLUDE,
  type RecordRow,
  toServiceRecord,
  toServiceRecordInput,
} from "./service-record.mapper";

/** A service record linked to fault codes, as Diagnostics reads it. */
export type FaultCodeRepair = {
  recordId: string;
  title: string;
  /** YYYY-MM-DD */
  serviceDate: string;
  createdAt: Date;
  codes: string[];
};

const NOT_FOUND = "Service record not found";
const fieldError = (field: string, message: string) => ({ message, details: [{ field, message }] });
/** Newest first; undated readings last within a day; stable for paging. */
const ORDER: Prisma.ServiceRecordOrderByWithRelationInput[] = [
  { serviceDate: "desc" },
  { odometerKm: { sort: "desc", nulls: "last" } },
  { createdAt: "desc" },
  { id: "desc" },
];

/** The history filters as a query (docs/architecture/maintenance.md §3); always one vehicle's. */
function recordWhere(
  userId: string,
  vehicleId: string,
  filters: ServiceRecordFilters,
): Prisma.ServiceRecordWhereInput {
  const { scheduleId, search, from, to, group, type, providerId } = filters;
  const { minAmount, maxAmount, minKm, maxKm } = filters;
  const contains = search && { contains: literal(search), mode: "insensitive" as const };
  // Category names live in shared code, so a name search becomes the matching keys.
  const categories =
    search &&
    MAINTENANCE_CATEGORY_KEYS.filter((key) =>
      maintenanceCategoryName(key).toLowerCase().includes(search.toLowerCase()),
    );
  return {
    userId,
    vehicleId,
    ...(scheduleId && { items: { some: { scheduleId } } }),
    ...(contains && {
      OR: [
        { title: contains },
        { description: contains },
        { notes: contains },
        { technician: contains },
        { provider: { name: contains } },
        { items: { some: { OR: [{ name: contains }, { partNumber: contains }] } } },
        ...(categories && categories.length ? [{ categoryKey: { in: categories } }] : []),
      ],
    }),
    ...((from || to) && {
      serviceDate: { ...(from && { gte: toDbDate(from)! }), ...(to && { lte: toDbDate(to)! }) },
    }),
    ...(group && { categoryKey: { startsWith: `${group}.` } }),
    ...(type && { type }),
    ...(providerId && { providerId }),
    ...((minAmount || maxAmount) && {
      totalAmount: { ...(minAmount && { gte: minAmount }), ...(maxAmount && { lte: maxAmount }) },
    }),
    ...((minKm != null || maxKm != null) && {
      odometerKm: { ...(minKm != null && { gte: minKm }), ...(maxKm != null && { lte: maxKm }) },
    }),
  };
}

function assertActive(vehicle: Vehicle) {
  if (vehicle.archivedAt) {
    throw new ConflictException(
      `${vehicle.make} ${vehicle.model} is archived. Restore it to change its maintenance.`,
    );
  }
}

/**
 * Service and repair records (docs/architecture/maintenance.md). A record joins the vehicle's one
 * odometer history, can complete schedules (its items), and keeps its money as one linked expense,
 * all in one transaction under the vehicle's lock.
 */
@Injectable()
export class ServiceRecordsService {
  private readonly logger = new Logger(ServiceRecordsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly vehicles: VehiclesService,
    private readonly linked: LinkedExpensesService,
    private readonly odometer: OdometerHistoryService,
    private readonly regional: RegionalService,
  ) {}

  async list(
    userId: string,
    vehicleId: string,
    query: ServiceRecordListQuery,
  ): Promise<Paginated<ServiceRecord>> {
    await this.vehicles.findOwned(userId, vehicleId);
    const where = recordWhere(userId, vehicleId, query);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.serviceRecord.findMany({
        where,
        include: RECORD_INCLUDE,
        orderBy: ORDER,
        ...pageArgs(query),
      }),
      this.prisma.serviceRecord.count({ where }),
    ]);
    return new Paginated(await this.present(rows), pageMeta(query, total));
  }

  /** How many records match the filters and what they cost (every page). */
  async summary(
    userId: string,
    vehicleId: string,
    filters: ServiceRecordFilters,
  ): Promise<ServiceRecordSummary> {
    await this.vehicles.findOwned(userId, vehicleId);
    const { _count, _sum } = await this.prisma.serviceRecord.aggregate({
      where: recordWhere(userId, vehicleId, filters),
      _count: true,
      _sum: { totalAmount: true },
    });
    return { count: _count, totalAmount: (_sum.totalAmount ?? new Prisma.Decimal(0)).toFixed(2) };
  }

  /** The latest records and how many there are (the overview's "recent maintenance"). */
  async recent(userId: string, vehicleId: string, take: number) {
    const where = { userId, vehicleId };
    const [rows, count] = await this.prisma.$transaction([
      this.prisma.serviceRecord.findMany({ where, include: RECORD_INCLUDE, orderBy: ORDER, take }),
      this.prisma.serviceRecord.count({ where }),
    ]);
    return { recent: await this.present(rows), count };
  }

  /** Records linked to fault codes (Diagnostics), oldest first. */
  async faultCodeRepairs(userId: string, vehicleId: string): Promise<FaultCodeRepair[]> {
    const rows = await this.prisma.serviceRecord.findMany({
      where: { userId, vehicleId, NOT: { faultCodes: { isEmpty: true } } },
      select: { id: true, title: true, serviceDate: true, createdAt: true, faultCodes: true },
      orderBy: [{ serviceDate: "asc" }, { createdAt: "asc" }],
    });
    return rows.map((row) => ({
      recordId: row.id,
      title: row.title,
      serviceDate: row.serviceDate.toISOString().slice(0, 10),
      createdAt: row.createdAt,
      codes: row.faultCodes,
    }));
  }

  async get(userId: string, vehicleId: string, id: string): Promise<ServiceRecord> {
    await this.vehicles.findOwned(userId, vehicleId);
    const row = await this.prisma.serviceRecord.findFirst({
      where: { id, userId, vehicleId },
      include: RECORD_INCLUDE,
    });
    if (!row) throw new NotFoundException(NOT_FOUND);
    return (await this.present([row]))[0]!;
  }

  async create(
    userId: string,
    vehicleId: string,
    input: CreateServiceRecordValues,
  ): Promise<ServiceRecord> {
    const id = await this.prisma.$transaction(async (tx) => {
      const vehicle = await this.vehicles.lockOwned(userId, vehicleId, tx);
      assertActive(vehicle);
      // A retried save (same client id, same parent) returns the record it already made.
      const replayed = await alreadyCreated(tx, userId, input.id, (clientId) =>
        tx.serviceRecord.findFirst({
          where: { id: clientId, userId, vehicleId },
          select: { id: true },
        }),
      );
      if (replayed) return replayed;
      const id = input.id ?? randomUUID();
      await this.write(tx, vehicle, id, input, null);
      return id;
    });
    this.logger.log(`Service record ${id} created`);
    return this.get(userId, vehicleId, id);
  }

  /** Merges onto the stored record and re-checks it whole; `items` replaces the list. */
  async update(
    userId: string,
    vehicleId: string,
    id: string,
    input: UpdateServiceRecordValues,
    expected?: Date,
  ): Promise<ServiceRecord> {
    await this.prisma.$transaction(async (tx) => {
      const { vehicle, row } = await this.locked(tx, userId, vehicleId, id);
      assertUnchanged(row, expected);
      const changes = Object.fromEntries(
        Object.entries(input).filter(([, value]) => value !== undefined),
      );
      // A new breakdown recomputes the total; a stored total mustn't contradict it.
      const breakdownChanged = [
        "labourAmount",
        "partsAmount",
        "otherAmount",
        "taxAmount",
        "discountAmount",
      ].some((key) => key in changes);
      const stored = toServiceRecordInput(row);
      const parsed = createServiceRecordSchema.safeParse({
        ...stored,
        ...(breakdownChanged && !("totalAmount" in changes) && { totalAmount: null }),
        ...changes,
      });
      if (!parsed.success) throw new ZodValidationException(parsed.error);
      await this.write(tx, vehicle, id, parsed.data, row);
    });
    this.logger.log(`Service record ${id} updated`);
    return this.get(userId, vehicleId, id);
  }

  /** Removes its expense (and that expense's refunds) too. The vehicle keeps its odometer. */
  async remove(userId: string, vehicleId: string, id: string, expected?: Date): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      assertUnchanged((await this.locked(tx, userId, vehicleId, id)).row, expected);
      await tx.serviceRecord.delete({ where: { id } });
      await this.linked.remove(tx, "MAINTENANCE", id);
    });
    this.logger.log(`Service record ${id} deleted`);
  }

  /** A workshop's visits across the user's vehicles, newest first (the caller checks it's theirs). */
  async byProvider(
    userId: string,
    providerId: string,
    page: PaginationQuery,
  ): Promise<Paginated<ServiceRecord>> {
    const where = { userId, providerId };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.serviceRecord.findMany({
        where,
        include: RECORD_INCLUDE,
        orderBy: ORDER,
        ...pageArgs(page),
      }),
      this.prisma.serviceRecord.count({ where }),
    ]);
    return new Paginated(await this.present(rows), pageMeta(page, total));
  }

  /**
   * A new record inside another module's write (a component replacement), under the vehicle's
   * lock the caller holds: the same checks, money and odometer handling as `create`.
   */
  createInTransaction(
    tx: Prisma.TransactionClient,
    vehicle: Vehicle,
    id: string,
    values: CreateServiceRecordValues,
  ) {
    return this.write(tx, vehicle, id, values, null);
  }

  /** Writes a validated record (new when `current` is null) with its items, money and reading. */
  private async write(
    tx: Prisma.TransactionClient,
    vehicle: Vehicle,
    id: string,
    values: CreateServiceRecordValues,
    current: RecordRow | null,
  ) {
    const items = values.items ?? [];
    await this.assertSchedules(tx, vehicle, id, values);
    if (values.odometerKm != null) {
      await this.assertOdometerInOrder(tx, vehicle, values.serviceDate, values.odometerKm, id);
    }
    const provider = values.providerName
      ? await this.providerNamed(tx, vehicle.userId, values.providerName)
      : null;
    const total = serviceRecordTotal(values);
    const data = {
      type: values.type,
      title: values.title,
      categoryKey: values.categoryKey,
      serviceDate: toDbDate(values.serviceDate)!,
      odometerKm: values.odometerKm ?? null,
      providerId: provider?.id ?? null,
      technician: values.technician ?? null,
      description: values.description ?? null,
      labourAmount: values.labourAmount ?? null,
      partsAmount: values.partsAmount ?? null,
      otherAmount: values.otherAmount ?? null,
      taxAmount: values.taxAmount ?? null,
      discountAmount: values.discountAmount ?? null,
      totalAmount: total,
      paymentMethod: values.paymentMethod ?? null,
      warrantyUntil: toDbDate(values.warrantyUntil),
      warrantyNotes: values.warrantyNotes ?? null,
      notes: values.notes ?? null,
      faultCodes: values.faultCodes ?? [],
    };
    const itemRows = items.map((item, position) => ({
      position,
      name: item.name,
      partNumber: item.partNumber ?? null,
      scheduleId: item.scheduleId ?? null,
      componentId: item.componentId ?? null,
    }));
    if (current) {
      await tx.serviceRecordItem.deleteMany({ where: { recordId: id } });
      await tx.serviceRecord.update({
        where: { id },
        data: { ...data, items: { create: itemRows } },
      });
    } else {
      await tx.serviceRecord.create({
        data: {
          ...data,
          id,
          userId: vehicle.userId,
          vehicleId: vehicle.id,
          items: { create: itemRows },
        },
      });
    }

    // One expense per record while it cost something; ₹0 records keep none.
    if (new Prisma.Decimal(total).greaterThan(0)) {
      await this.linked.sync(
        tx,
        toMaintenanceExpense(
          { ...values, id, userId: vehicle.userId, vehicleId: vehicle.id },
          total,
          provider?.name ?? null,
        ),
      );
    } else if (current) {
      await this.linked.remove(tx, "MAINTENANCE", id);
    }

    if (values.odometerKm != null)
      await this.vehicles.raiseOdometer(vehicle.id, values.odometerKm, tx);
    const was = current?.odometerKm;
    if (was != null && (values.odometerKm ?? 0) < was) {
      // A corrected typo (84120 → 8412) mustn't leave the vehicle at the wrong reading.
      // correctOdometer follows the highest reading left in the one history.
      await this.vehicles.correctOdometer(vehicle.id, was, 0, tx);
    }
  }

  /**
   * Items may complete only this vehicle's schedules, once per day each; a schedule due by
   * distance needs the reading, or its countdown couldn't restart.
   */
  private async assertSchedules(
    tx: Prisma.TransactionClient,
    vehicle: Vehicle,
    recordId: string,
    values: CreateServiceRecordValues,
  ) {
    const items = values.items ?? [];
    const componentIds = items.flatMap((item) => (item.componentId ? [item.componentId] : []));
    if (componentIds.length) {
      const found = await tx.vehicleComponent.findMany({
        where: { id: { in: componentIds }, userId: vehicle.userId, vehicleId: vehicle.id },
        select: { id: true },
      });
      const missing = items.findIndex(
        (item) => item.componentId && !found.some((row) => row.id === item.componentId),
      );
      if (missing >= 0) {
        throw new BadRequestException(
          fieldError(`items.${missing}.componentId`, "Choose a component of this vehicle"),
        );
      }
    }
    const ids = items.flatMap((item) => (item.scheduleId ? [item.scheduleId] : []));
    if (!ids.length) return;
    const schedules = await tx.maintenanceSchedule.findMany({
      where: { id: { in: ids }, userId: vehicle.userId, vehicleId: vehicle.id },
      select: { id: true, name: true, intervalKm: true, dueKm: true },
    });
    const indexOf = (scheduleId: string) =>
      items.findIndex((item) => item.scheduleId === scheduleId);
    for (const scheduleId of ids) {
      if (!schedules.some((schedule) => schedule.id === scheduleId)) {
        throw new BadRequestException(
          fieldError(
            `items.${indexOf(scheduleId)}.scheduleId`,
            "Choose a schedule of this vehicle",
          ),
        );
      }
    }
    const byDistance = schedules.find(
      (schedule) => schedule.intervalKm != null || schedule.dueKm != null,
    );
    if (byDistance && values.odometerKm == null) {
      throw new BadRequestException(
        fieldError(
          "odometerKm",
          `Add the odometer reading: this completes ${byDistance.name}, which is due by distance`,
        ),
      );
    }
    const twin = await tx.serviceRecordItem.findFirst({
      where: {
        scheduleId: { in: ids },
        recordId: { not: recordId },
        record: { serviceDate: toDbDate(values.serviceDate)! },
      },
      select: { scheduleId: true, record: { select: { title: true } } },
    });
    if (twin) {
      const name = schedules.find((schedule) => schedule.id === twin.scheduleId)?.name;
      throw new ConflictException(
        fieldError(
          `items.${indexOf(twin.scheduleId!)}.scheduleId`,
          `${name} was already completed that day by "${twin.record.title}"`,
        ),
      );
    }
  }

  /**
   * The vehicle's one odometer history (OdometerHistoryService). A reading can't be below one
   * from an earlier day or above one from a later day; same-day readings aren't ordered.
   */
  private async assertOdometerInOrder(
    tx: Prisma.TransactionClient,
    vehicle: Vehicle,
    serviceDate: string,
    odometerKm: number,
    recordId: string,
  ) {
    const date = toDbDate(serviceDate)!;
    const { before, after } = await this.odometer.around(
      tx,
      vehicle.id,
      { from: date, to: date },
      { serviceRecordId: recordId },
    );
    const low = before && odometerKm < before.km;
    if (low || (after && odometerKm > after.km)) {
      const { distance, day } = await this.regional.text(vehicle.userId);
      const clash = low
        ? `Lower than ${distance(before.km)}, recorded on ${day(before.date)}. Check the reading or the date.`
        : `Higher than ${distance(after!.km)}, recorded later on ${day(after!.date)}. Check the reading or the date.`;
      throw new ConflictException({
        message: "This odometer reading is out of order with your other records.",
        details: [{ field: "odometerKm", message: clash }],
      });
    }
  }

  /** The user's workshop with this name (any case), created on first use. */
  async providerNamed(tx: Prisma.TransactionClient, userId: string, name: string) {
    const existing = await tx.serviceProvider.findFirst({
      where: { userId, name: { equals: name, mode: "insensitive" } },
      select: { id: true, name: true },
    });
    return (
      existing ??
      tx.serviceProvider.create({ data: { userId, name }, select: { id: true, name: true } })
    );
  }

  private async locked(
    tx: Prisma.TransactionClient,
    userId: string,
    vehicleId: string,
    id: string,
  ) {
    const vehicle = await this.vehicles.lockOwned(userId, vehicleId, tx);
    assertActive(vehicle);
    const row = await tx.serviceRecord.findFirst({
      where: { id, userId, vehicleId },
      include: RECORD_INCLUDE,
    });
    if (!row) throw new NotFoundException(NOT_FOUND);
    return { vehicle, row };
  }

  private async present(rows: RecordRow[]): Promise<ServiceRecord[]> {
    const expenses = await this.linked.expenseIdsFor(
      this.prisma,
      "MAINTENANCE",
      rows.map((row) => row.id),
    );
    return rows.map((row) => toServiceRecord(row, expenses.get(row.id) ?? null));
  }
}
