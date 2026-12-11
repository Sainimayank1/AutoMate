import {
  type BulkCreateSchedulesValues,
  createScheduleSchema,
  type CreateScheduleValues,
  maintenanceCategoryName,
  type MaintenanceOverview,
  type MaintenanceOverviewQuery,
  type MaintenancePlanSummary,
  type MaintenanceSchedule,
  ReportingPeriod,
  resolvePeriod,
  type ScheduleListQuery,
  ScheduleStatus,
  todayIn,
  type UpdateScheduleValues,
} from "@automate/shared";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { ZodValidationException } from "nestjs-zod";

import { Paginated } from "@/common/pagination/paginated";
import { assertUnchanged } from "@/common/sync/preconditions";
import { alreadyCreated } from "@/common/sync/replays";
import { PrismaService } from "@/database/prisma.service";
import { Prisma, type Vehicle } from "@/generated/prisma/client";
import { ExpensesService } from "@/modules/expenses/expenses.service";
import { VehiclesService } from "@/modules/vehicles/vehicles.service";
import { RegionalService } from "@/regional/regional.service";

import { SCHEDULE_INCLUDE, toDbDate, toSchedule, toScheduleInput } from "./maintenance.mapper";
import { SPEND_CATEGORY_KEYS, summarizeSpend } from "./maintenance-spend";
import { maintenanceStatus } from "./maintenance-status";
import { byUrgency, overviewState } from "./schedule-engine";
import { ServiceRecordsService } from "./service-records.service";

const NOT_FOUND = "Maintenance schedule not found";
const ACTIVE_DUE: ScheduleStatus[] = [
  ScheduleStatus.DUE,
  ScheduleStatus.DUE_SOON,
  ScheduleStatus.UPCOMING,
];

/** The stages Notifications reminds about. */
const isOnce = (schedule: MaintenanceSchedule) =>
  schedule.intervalKm === null && schedule.intervalMonths === null;

const REMINDED: ScheduleStatus[] = [
  ScheduleStatus.OVERDUE,
  ScheduleStatus.DUE,
  ScheduleStatus.DUE_SOON,
];

/** Columns from validated input (create, or a merged PATCH). */
const rowData = (values: CreateScheduleValues) => ({
  name: values.name,
  categoryKey: values.categoryKey,
  intervalKm: values.intervalKm ?? null,
  intervalMonths: values.intervalMonths ?? null,
  dueDate: toDbDate(values.dueDate),
  dueKm: values.dueKm ?? null,
  lastDoneDate: toDbDate(values.lastDoneDate),
  lastDoneKm: values.lastDoneKm ?? null,
  remindersEnabled: values.remindersEnabled ?? true,
  leadDays: values.leadDays ?? null,
  leadKm: values.leadKm ?? null,
  priority: values.priority ?? "NORMAL",
  componentId: values.componentId ?? null,
  estimatedCost: values.estimatedCost ?? null,
  notes: values.notes ?? null,
});

/** A schedule may watch only a part fitted to the same vehicle. */
async function assertComponent(
  tx: Prisma.TransactionClient,
  vehicle: Vehicle,
  componentId: string | null | undefined,
) {
  if (!componentId) return;
  const found = await tx.vehicleComponent.count({
    where: { id: componentId, userId: vehicle.userId, vehicleId: vehicle.id, state: "INSTALLED" },
  });
  if (!found) {
    const message = "Choose a fitted component of this vehicle";
    throw new BadRequestException({ message, details: [{ field: "componentId", message }] });
  }
}

function assertActive(vehicle: Vehicle) {
  if (vehicle.archivedAt) {
    throw new ConflictException(
      `${vehicle.make} ${vehicle.model} is archived. Restore it to change its maintenance.`,
    );
  }
}

/** "Last done" can't be ahead of the vehicle's reading (the reading would be wrong, not the past). */
async function assertLastDoneKm(
  lastDoneKm: number | null | undefined,
  vehicle: Vehicle,
  regional: RegionalService,
) {
  if (lastDoneKm == null || lastDoneKm <= vehicle.odometerKm) return;
  const { distance } = await regional.text(vehicle.userId);
  const message = `Higher than the current odometer (${distance(vehicle.odometerKm)}). Check the reading or update the odometer first.`;
  throw new ConflictException({ message, details: [{ field: "lastDoneKm", message }] });
}

/**
 * Maintenance schedules and the overview (docs/architecture/maintenance.md). Every query is
 * scoped by user and vehicle; due figures are computed on read, never stored.
 */
@Injectable()
export class MaintenanceService {
  private readonly logger = new Logger(MaintenanceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly vehicles: VehiclesService,
    private readonly expenses: ExpensesService,
    private readonly records: ServiceRecordsService,
    private readonly regional: RegionalService,
  ) {}

  /**
   * Every schedule of the vehicle with its due figures, most urgent first.
   * shortcut: computes all of a vehicle's schedules per request (status is derived); fine for
   * tens of schedules, move the paging into SQL if a vehicle ever has hundreds.
   */
  private async computed(vehicle: Vehicle): Promise<MaintenanceSchedule[]> {
    const { timeZone } = await this.regional.of(vehicle.userId);
    const today = todayIn(timeZone);
    const rows = await this.prisma.maintenanceSchedule.findMany({
      where: { vehicleId: vehicle.id, userId: vehicle.userId },
      include: SCHEDULE_INCLUDE,
    });
    const lead = await this.userLead(vehicle.userId);
    return rows
      .map((row) => toSchedule(row, vehicle.odometerKm, today, timeZone, lead))
      .sort(byUrgency);
  }

  async list(
    userId: string,
    vehicleId: string,
    { status, search, once, ...page }: ScheduleListQuery,
  ): Promise<Paginated<MaintenanceSchedule>> {
    const vehicle = await this.vehicles.findOwned(userId, vehicleId);
    const needle = search?.toLowerCase();
    const matches = (await this.computed(vehicle)).filter(
      (schedule) =>
        (!status || schedule.due.status === status) &&
        (!once || isOnce(schedule)) &&
        (!needle ||
          schedule.name.toLowerCase().includes(needle) ||
          maintenanceCategoryName(schedule.categoryKey).toLowerCase().includes(needle)),
    );
    return Paginated.of(matches, page);
  }

  /** The Planner's total: open one-time jobs and their estimates (never counted as spend). */
  async plan(userId: string, vehicleId: string): Promise<MaintenancePlanSummary> {
    const vehicle = await this.vehicles.findOwned(userId, vehicleId);
    const open = (await this.computed(vehicle)).filter(
      (schedule) =>
        isOnce(schedule) &&
        schedule.due.status !== ScheduleStatus.COMPLETED &&
        schedule.pausedAt === null,
    );
    return {
      open: open.length,
      estimatedTotal: open
        .reduce((sum, schedule) => sum.plus(schedule.estimatedCost ?? 0), new Prisma.Decimal(0))
        .toFixed(2),
      withoutEstimate: open.filter((schedule) => schedule.estimatedCost === null).length,
    };
  }

  async get(userId: string, vehicleId: string, id: string): Promise<MaintenanceSchedule> {
    const vehicle = await this.vehicles.findOwned(userId, vehicleId);
    const row = await this.prisma.maintenanceSchedule.findFirst({
      where: { id, userId, vehicleId },
      include: SCHEDULE_INCLUDE,
    });
    if (!row) throw new NotFoundException(NOT_FOUND);
    const { timeZone } = await this.regional.of(userId);
    return toSchedule(
      row,
      vehicle.odometerKm,
      todayIn(timeZone),
      timeZone,
      await this.userLead(vehicle.userId),
    );
  }

  async create(
    userId: string,
    vehicleId: string,
    input: CreateScheduleValues,
  ): Promise<MaintenanceSchedule> {
    const id = await this.prisma.$transaction(async (tx) => {
      const vehicle = await this.vehicles.lockOwned(userId, vehicleId, tx);
      assertActive(vehicle);
      // A retried save (same client id, same parent) returns the schedule it already made.
      const replayed = await alreadyCreated(tx, userId, input.id, (clientId) =>
        tx.maintenanceSchedule.findFirst({
          where: { id: clientId, userId, vehicleId },
          select: { id: true },
        }),
      );
      if (replayed) return replayed;
      await assertLastDoneKm(input.lastDoneKm, vehicle, this.regional);
      await assertComponent(tx, vehicle, input.componentId);
      const finding = input.inspectionItemId
        ? await tx.inspectionItem.findFirst({
            where: {
              id: input.inspectionItemId,
              inspection: { userId, vehicleId },
            },
            select: { id: true },
          })
        : null;
      if (input.inspectionItemId && !finding) {
        throw new BadRequestException("That inspection finding isn't this vehicle's");
      }
      const row = await tx.maintenanceSchedule.create({
        data: {
          ...rowData(input),
          ...(input.id && { id: input.id }),
          userId,
          vehicleId,
          addedOdometerKm: vehicle.odometerKm,
        },
      });
      // The finding now points at the schedule that follows it up.
      if (finding) {
        await tx.inspectionItem.update({
          where: { id: finding.id },
          data: { followUpScheduleId: row.id },
        });
      }
      return row.id;
    });
    this.logger.log(`Maintenance schedule ${id} created`);
    return this.get(userId, vehicleId, id);
  }

  /** Several schedules at once (a reviewed template), in one transaction: all or none. */
  async createMany(
    userId: string,
    vehicleId: string,
    { schedules }: BulkCreateSchedulesValues,
  ): Promise<MaintenanceSchedule[]> {
    const ids = await this.prisma.$transaction(async (tx) => {
      const vehicle = await this.vehicles.lockOwned(userId, vehicleId, tx);
      assertActive(vehicle);
      // All or none, so the first one's client id says whether this set was already added.
      const replayed = await alreadyCreated(tx, userId, schedules[0]?.id, (clientId) =>
        tx.maintenanceSchedule.findFirst({
          where: { id: clientId, userId, vehicleId },
          select: { id: true },
        }),
      );
      if (replayed) return schedules.map((input) => input.id!);
      const made: string[] = [];
      for (const input of schedules) {
        await assertLastDoneKm(input.lastDoneKm, vehicle, this.regional);
        await assertComponent(tx, vehicle, input.componentId);
        const row = await tx.maintenanceSchedule.create({
          data: {
            ...rowData(input),
            ...(input.id && { id: input.id }),
            userId,
            vehicleId,
            addedOdometerKm: vehicle.odometerKm,
          },
        });
        made.push(row.id);
      }
      return made;
    });
    this.logger.log(`${ids.length} maintenance schedules created`);
    const all = await this.computed(await this.vehicles.findOwned(userId, vehicleId));
    return all.filter((schedule) => ids.includes(schedule.id));
  }

  /** Merges onto the stored schedule and re-checks it whole. History is never rewritten. */
  async update(
    userId: string,
    vehicleId: string,
    id: string,
    input: UpdateScheduleValues,
    expected?: Date,
  ): Promise<MaintenanceSchedule> {
    await this.prisma.$transaction(async (tx) => {
      const { vehicle, row } = await this.locked(tx, userId, vehicleId, id);
      assertUnchanged(row, expected);
      const changes = Object.fromEntries(
        Object.entries(input).filter(([, value]) => value !== undefined),
      );
      const parsed = createScheduleSchema.safeParse({ ...toScheduleInput(row), ...changes });
      if (!parsed.success) throw new ZodValidationException(parsed.error);
      if (input.lastDoneKm !== undefined) {
        await assertLastDoneKm(parsed.data.lastDoneKm, vehicle, this.regional);
      }
      if (input.componentId !== undefined) {
        await assertComponent(tx, vehicle, parsed.data.componentId);
      }
      await tx.maintenanceSchedule.update({ where: { id }, data: rowData(parsed.data) });
    });
    this.logger.log(`Maintenance schedule ${id} updated`);
    return this.get(userId, vehicleId, id);
  }

  async remove(userId: string, vehicleId: string, id: string, expected?: Date): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { row } = await this.locked(tx, userId, vehicleId, id);
      assertUnchanged(row, expected);
      await tx.maintenanceSchedule.delete({ where: { id } });
    });
    this.logger.log(`Maintenance schedule ${id} deleted`);
  }

  /** Pause or resume; doing it twice changes nothing. */
  async setPaused(
    userId: string,
    vehicleId: string,
    id: string,
    paused: boolean,
  ): Promise<MaintenanceSchedule> {
    await this.prisma.$transaction(async (tx) => {
      const { row } = await this.locked(tx, userId, vehicleId, id);
      if ((row.pausedAt !== null) === paused) return;
      await tx.maintenanceSchedule.update({
        where: { id },
        data: { pausedAt: paused ? new Date() : null },
      });
      this.logger.log(`Maintenance schedule ${id} ${paused ? "paused" : "resumed"}`);
    });
    return this.get(userId, vehicleId, id);
  }

  /** Every schedule of the vehicle with its due figures (for components' status). */
  schedulesOf(vehicle: Vehicle) {
    return this.computed(vehicle);
  }

  /** Overdue and due items whatever the period; spending for the period, from Expenses. */
  async overview(
    userId: string,
    vehicleId: string,
    query: MaintenanceOverviewQuery,
  ): Promise<MaintenanceOverview> {
    const vehicle = await this.vehicles.findOwned(userId, vehicleId);
    const custom =
      query.period === ReportingPeriod.CUSTOM ? { from: query.from!, to: query.to! } : undefined;
    const period = resolvePeriod(query.period, await this.regional.today(userId), custom);
    const [schedules, current, previous, records] = await Promise.all([
      this.computed(vehicle),
      this.expenses.spendByMonth(userId, vehicleId, period, SPEND_CATEGORY_KEYS),
      this.expenses.spendByMonth(userId, vehicleId, period.previous, SPEND_CATEGORY_KEYS),
      this.records.recent(userId, vehicleId, 5),
    ]);
    return {
      odometerKm: vehicle.odometerKm,
      period,
      ...summarize(schedules),
      recordCount: records.count,
      recent: records.recent,
      spend: summarizeSpend(current, previous, period),
    };
  }

  /**
   * The dashboard's one read (dashboard.md §6): its status items and the maintenance card, from a
   * single computation of the schedules and without the spending queries.
   */
  async snapshot(userId: string, vehicleId: string) {
    const vehicle = await this.vehicles.findOwned(userId, vehicleId);
    const [schedules, records, text] = await Promise.all([
      this.computed(vehicle),
      this.records.recent(userId, vehicleId, 1),
      this.regional.text(userId),
    ]);
    return {
      status: maintenanceStatus(schedules, text),
      ...summarize(schedules),
      recordCount: records.count,
      lastService: records.recent[0] ?? null,
    };
  }

  /** Schedules with reminders on that are due soon, due or overdue (Notifications reads these). */
  async reminders(userId: string, vehicleId: string): Promise<MaintenanceSchedule[]> {
    const vehicle = await this.vehicles.findOwned(userId, vehicleId);
    return (await this.computed(vehicle)).filter(
      (schedule) => schedule.remindersEnabled && REMINDED.includes(schedule.due.status),
    );
  }

  /** The user's "due soon" lead for schedules without their own (Settings → reminder timing). */
  private async userLead(userId: string) {
    const prefs = await this.prisma.userPreference.findUnique({
      where: { userId },
      select: { serviceLeadDays: true, serviceLeadKm: true },
    });
    return prefs ? { days: prefs.serviceLeadDays, km: prefs.serviceLeadKm } : undefined;
  }

  /** The schedule under its vehicle's lock; archived vehicles are read-only. */
  private async locked(
    tx: Prisma.TransactionClient,
    userId: string,
    vehicleId: string,
    id: string,
  ) {
    const vehicle = await this.vehicles.lockOwned(userId, vehicleId, tx);
    assertActive(vehicle);
    const row = await tx.maintenanceSchedule.findFirst({ where: { id, userId, vehicleId } });
    if (!row) throw new NotFoundException(NOT_FOUND);
    return { vehicle, row };
  }
}

/** State, counts by status, every overdue schedule and the next five due (most urgent first). */
function summarize(schedules: MaintenanceSchedule[]) {
  const counts = Object.fromEntries(
    Object.values(ScheduleStatus).map((status) => [status, 0]),
  ) as Record<ScheduleStatus, number>;
  for (const schedule of schedules) counts[schedule.due.status] += 1;
  return {
    state: overviewState(schedules.map((schedule) => schedule.due.status)),
    counts,
    overdue: schedules.filter((schedule) => schedule.due.status === ScheduleStatus.OVERDUE),
    upcoming: schedules.filter((schedule) => ACTIVE_DUE.includes(schedule.due.status)).slice(0, 5),
    next:
      schedules.find(
        (schedule) =>
          ACTIVE_DUE.includes(schedule.due.status) ||
          schedule.due.status === ScheduleStatus.UP_TO_DATE,
      ) ?? null,
  };
}
