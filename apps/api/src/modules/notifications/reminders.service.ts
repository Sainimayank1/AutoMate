import {
  type CreateReminderValues,
  nextReminderDate,
  pageMeta,
  type Reminder,
  type ReminderListQuery,
  ReminderRepeat,
  reminderState,
  type UpdateReminderValues,
} from "@automate/shared";
import { Injectable, NotFoundException } from "@nestjs/common";

import { pageArgs, Paginated } from "@/common/pagination/paginated";
import { assertUnchanged } from "@/common/sync/preconditions";
import { alreadyCreated } from "@/common/sync/replays";
import { PrismaService } from "@/database/prisma.service";
import type { Prisma, Reminder as ReminderRow } from "@/generated/prisma/client";
import { VehicleAccessService } from "@/modules/vehicles/access/vehicle-access.service";
import { RegionalService } from "@/regional/regional.service";

const NOT_FOUND = "Reminder not found";
const toDbDate = (date: string) => new Date(`${date}T00:00:00.000Z`);

function toReminder(row: ReminderRow, today: string): Reminder {
  const dueDate = row.dueDate.toISOString().slice(0, 10);
  const doneAt = row.doneAt?.toISOString() ?? null;
  return {
    id: row.id,
    vehicleId: row.vehicleId,
    title: row.title,
    dueDate,
    remindDaysBefore: row.remindDaysBefore,
    repeat: row.repeat,
    notes: row.notes,
    doneAt,
    state: reminderState({ dueDate, remindDaysBefore: row.remindDaysBefore, doneAt }, today),
    daysLeft: Math.round((Date.parse(dueDate) - Date.parse(today)) / 86_400_000),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** The user's own reminders (M10), private even on a shared vehicle: a date, an optional vehicle and how many days before. */
@Injectable()
export class RemindersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: VehicleAccessService,
    private readonly regional: RegionalService,
  ) {}

  /** Open ones soonest first; done ones latest done first. */
  async list(userId: string, { status, vehicleId, ...page }: ReminderListQuery) {
    if (vehicleId) await this.access.require(userId, vehicleId, "vehicle.read");
    const where = {
      userId,
      doneAt: status === "done" ? { not: null } : null,
      ...(vehicleId && { vehicleId }),
    };
    const [rows, total] = await Promise.all([
      this.prisma.reminder.findMany({
        where,
        orderBy:
          status === "done"
            ? [{ doneAt: "desc" }, { id: "desc" }]
            : [{ dueDate: "asc" }, { id: "asc" }],
        ...pageArgs(page),
      }),
      this.prisma.reminder.count({ where }),
    ]);
    const today = await this.regional.today(userId);
    return new Paginated(
      rows.map((row) => toReminder(row, today)),
      pageMeta(page, total),
    );
  }

  /** Open reminders a notification or the dashboard could be about (due within a year or past). */
  async open(userId: string, vehicleId?: string): Promise<Reminder[]> {
    const today = await this.regional.today(userId);
    const rows = await this.prisma.reminder.findMany({
      where: { userId, doneAt: null, ...(vehicleId && { vehicleId }) },
      orderBy: [{ dueDate: "asc" }, { id: "asc" }],
    });
    return rows.map((row) => toReminder(row, today));
  }

  async get(userId: string, id: string): Promise<Reminder> {
    return toReminder(await this.owned(userId, id), await this.regional.today(userId));
  }

  async create(userId: string, { id, ...values }: CreateReminderValues): Promise<Reminder> {
    // A retried save (same client id, same vehicle) gets the reminder it already created.
    const replayed = await alreadyCreated(this.prisma, userId, id, (clientId) =>
      this.prisma.reminder.findFirst({
        where: { id: clientId, userId, vehicleId: values.vehicleId ?? null },
      }),
    );
    if (replayed) return this.get(userId, replayed);
    if (values.vehicleId) await this.access.require(userId, values.vehicleId, "vehicle.read");
    const row = await this.prisma.reminder.create({
      data: { ...values, ...(id && { id }), userId, dueDate: toDbDate(values.dueDate) },
    });
    return toReminder(row, await this.regional.today(userId));
  }

  async update(
    userId: string,
    id: string,
    values: UpdateReminderValues,
    expected?: Date,
  ): Promise<Reminder> {
    if (values.vehicleId) await this.access.require(userId, values.vehicleId, "vehicle.read");
    const row = await this.prisma.$transaction(async (tx) => {
      assertUnchanged(await this.locked(tx, userId, id), expected);
      return tx.reminder.update({
        where: { id },
        data: { ...values, ...(values.dueDate && { dueDate: toDbDate(values.dueDate) }) },
      });
    });
    return toReminder(row, await this.regional.today(userId));
  }

  /** Done on a repeating reminder moves it to its next date (missed ones skipped) instead. */
  /** `occurrence`: the date being marked done; a repeating one already past it is left as it is. */
  async setDone(userId: string, id: string, done: boolean, occurrence?: string): Promise<Reminder> {
    const today = await this.regional.today(userId);
    const row = await this.prisma.$transaction(async (tx) => {
      const current = await this.locked(tx, userId, id);
      const repeats = done && current.repeat !== ReminderRepeat.NONE;
      // Sent again after it went through: moving it a second time would skip a date.
      if (repeats && occurrence && current.dueDate.toISOString().slice(0, 10) !== occurrence) {
        return current;
      }
      return tx.reminder.update({
        where: { id },
        data: repeats
          ? {
              dueDate: toDbDate(
                nextReminderDate(current.dueDate.toISOString().slice(0, 10), current.repeat, today),
              ),
              doneAt: null,
            }
          : { doneAt: done ? new Date() : null },
      });
    });
    return toReminder(row, today);
  }

  async remove(userId: string, id: string, expected?: Date): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      assertUnchanged(await this.locked(tx, userId, id), expected);
      await tx.reminder.delete({ where: { id } });
    });
  }

  /** The reminder, locked until the transaction ends so a version check holds for the write. */
  private async locked(tx: Prisma.TransactionClient, userId: string, id: string) {
    await tx.$queryRaw`SELECT 1 FROM reminders WHERE id = ${id}::uuid AND user_id = ${userId}::uuid FOR UPDATE`;
    const row = await tx.reminder.findFirst({ where: { id, userId } });
    if (!row) throw new NotFoundException(NOT_FOUND);
    return row;
  }

  private async owned(userId: string, id: string) {
    const row = await this.prisma.reminder.findFirst({ where: { id, userId } });
    if (!row) throw new NotFoundException(NOT_FOUND);
    return row;
  }
}
