import {
  addDays,
  type BackupFuelStation,
  type CreateFuelEntryValues,
  type DateWindow,
  type FuelEntry,
  type FuelEntryListQuery,
  type FuelLocation,
  type FuelLocationQuery,
  FUELS_FOR_VEHICLE,
  type FuelStationLinkValues,
  type FuelSummary,
  type FuelType,
  isFuelTotalPlausible,
  pageMeta,
  type UpdateFuelEntryValues,
  zonedInstant,
} from "@automate/shared";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";

import type { TextFormat } from "@/common/format";
import { pageArgs, Paginated } from "@/common/pagination/paginated";
import { PrismaService } from "@/database/prisma.service";
import type { Prisma, Vehicle as VehicleRow } from "@/generated/prisma/client";
import { LinkedExpensesService } from "@/modules/expenses/linked-expenses.service";
import { VehiclesService } from "@/modules/vehicles/vehicles.service";
import { RegionalService } from "@/regional/regional.service";

import { byHistoryOrder, computeMileage, fuelInWindow, summarize } from "./fuel.calculations";
import { FUEL_LOCATION_SELECT, toFuelEntry, toFuelLocation } from "./fuel.mapper";
import { toFuelExpense } from "./fuel-expense";
import { FuelStationsService } from "./fuel-stations.service";

const NOT_FOUND = "Fuel entry not found";

/**
 * Owns `fuel_entries`. Every query is scoped by `userId` and `vehicleId`; the vehicle comes from
 * `VehiclesService`, which also receives new odometer readings. Writes run in one transaction
 * holding the vehicle's row lock, so the odometer order can't be broken by concurrent saves.
 * Every fill-up is also an expense: the linked expense is created, updated and deleted in the same
 * transaction (`LinkedExpensesService`), so fuel spend appears in Expenses exactly once.
 */
@Injectable()
export class FuelService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly vehicles: VehiclesService,
    private readonly expenses: LinkedExpensesService,
    private readonly regional: RegionalService,
    private readonly stations: FuelStationsService,
  ) {}

  /**
   * Newest first, each with its place in the mileage sequence. Mileage needs the whole history,
   * so filters and the page apply after it is computed.
   */
  async list(
    userId: string,
    vehicleId: string,
    { tank, search, ...page }: FuelEntryListQuery,
  ): Promise<Paginated<FuelEntry>> {
    await this.vehicles.findOwned(userId, vehicleId);
    const needle = search?.toLowerCase();
    const matches = (await this.history(userId, vehicleId)).filter(
      (entry) =>
        (!tank || entry.isFullTank === (tank === "full")) &&
        (!needle ||
          [entry.stationName, entry.location, entry.notes, entry.fuelType].some((text) =>
            text?.toLowerCase().includes(needle),
          )),
    );
    return Paginated.of(matches, page);
  }

  /**
   * Fill-ups with a recorded location, newest first, from every vehicle of the user's or one, for
   * the map. Filters run in the database before paging; days are the account's own.
   */
  async locations(
    userId: string,
    { vehicleId, from, to, fuelType, ...page }: FuelLocationQuery,
  ): Promise<Paginated<FuelLocation>> {
    if (vehicleId) await this.vehicles.findOwned(userId, vehicleId);
    const { timeZone } = await this.regional.of(userId);
    const where: Prisma.FuelEntryWhereInput = {
      userId,
      latitude: { not: null },
      ...(vehicleId && { vehicleId }),
      ...(fuelType && { fuelType }),
      ...((from || to) && {
        filledAt: {
          ...(from && { gte: zonedInstant(from, timeZone) }),
          ...(to && { lt: zonedInstant(addDays(to, 1), timeZone) }),
        },
      }),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.fuelEntry.findMany({
        where,
        select: FUEL_LOCATION_SELECT,
        orderBy: [{ filledAt: "desc" }, { id: "desc" }],
        ...pageArgs(page),
      }),
      this.prisma.fuelEntry.count({ where }),
    ]);
    return new Paginated(rows.map(toFuelLocation), pageMeta(page, total));
  }

  /** Whether the vehicle has any fill-up. */
  async hasFills(userId: string, vehicleId: string): Promise<boolean> {
    return !!(await this.prisma.fuelEntry.findFirst({
      where: { userId, vehicleId },
      select: { id: true },
    }));
  }

  /** Fuel in each window (the dashboard's period and the one it's compared with). */
  async inWindows(userId: string, vehicleId: string, windows: DateWindow[]) {
    const vehicle = await this.vehicles.findOwned(userId, vehicleId);
    const [rows, { timeZone }] = await Promise.all([
      this.rows(userId, vehicleId),
      this.regional.of(userId),
    ]);
    return windows.map((window) => fuelInWindow(rows, vehicle.fuelType, window, timeZone));
  }

  async summary(userId: string, vehicleId: string): Promise<FuelSummary> {
    const vehicle = await this.vehicles.findOwned(userId, vehicleId);
    const [rows, { timeZone }] = await Promise.all([
      this.rows(userId, vehicleId),
      this.regional.of(userId),
    ]);
    return summarize(rows, vehicle.fuelType, timeZone);
  }

  async get(userId: string, vehicleId: string, id: string): Promise<FuelEntry> {
    const entry = (await this.history(userId, vehicleId)).find((item) => item.id === id);
    if (!entry) throw new NotFoundException(NOT_FOUND);
    return entry;
  }

  async create(
    userId: string,
    vehicleId: string,
    input: CreateFuelEntryValues,
  ): Promise<FuelEntry> {
    return this.get(userId, vehicleId, await this.insert(userId, vehicleId, input));
  }

  /**
   * Saves one fill-up and returns its id without re-reading the history. Bulk paths (restore,
   * transfer) use it: get() loads the whole history, which per row would be quadratic. A restored
   * station becomes the restoring account's own.
   */
  async insert(
    userId: string,
    vehicleId: string,
    input: CreateFuelEntryValues,
    station?: BackupFuelStation | null,
  ): Promise<string> {
    const text = await this.regional.text(userId);
    return this.prisma.$transaction(async (tx) => {
      const vehicle = await this.vehicles.lockOwned(userId, vehicleId, tx);
      assertWritable(vehicle, input.fuelType);
      const filledAt = new Date(input.filledAt);
      await assertOdometerInOrder(tx, vehicleId, filledAt, input.odometerKm, text);
      const linked = station && (await this.stations.findOrCreate(tx, userId, station));
      const row = await tx.fuelEntry.create({
        data: {
          ...input,
          ...withoutStaleCapture(input),
          ...(linked && { stationId: linked.id, stationName: linked.name }),
          filledAt,
          userId,
          vehicleId,
        },
      });
      await this.expenses.sync(tx, toFuelExpense(row, text));
      await this.vehicles.raiseOdometer(vehicleId, row.odometerKm, tx);
      return row.id;
    });
  }

  async update(
    userId: string,
    vehicleId: string,
    id: string,
    input: UpdateFuelEntryValues,
  ): Promise<FuelEntry> {
    const text = await this.regional.text(userId);
    await this.prisma.$transaction(async (tx) => {
      const vehicle = await this.vehicles.lockOwned(userId, vehicleId, tx);
      const current = await tx.fuelEntry.findFirst({ where: { id, userId, vehicleId } });
      if (!current) throw new NotFoundException(NOT_FOUND);
      // Only a changed fuel is checked: the vehicle's fuel type may have been edited since.
      assertWritable(
        vehicle,
        input.fuelType !== current.fuelType ? (input.fuelType ?? null) : null,
      );

      const filledAt = input.filledAt ? new Date(input.filledAt) : current.filledAt;
      const odometerKm = input.odometerKm ?? current.odometerKm;
      if (input.filledAt !== undefined || input.odometerKm !== undefined) {
        await assertOdometerInOrder(tx, vehicleId, filledAt, odometerKm, text, id);
      }
      const amounts = {
        quantity: input.quantity ?? current.quantity.toFixed(3),
        pricePerUnit: input.pricePerUnit ?? current.pricePerUnit.toFixed(6),
        totalAmount: input.totalAmount ?? current.totalAmount.toFixed(2),
      };
      if (!isFuelTotalPlausible(amounts.totalAmount, amounts.quantity, amounts.pricePerUnit)) {
        throw new BadRequestException({
          message: "Check the total amount.",
          details: [{ field: "totalAmount", message: "Doesn't match quantity × price" }],
        });
      }

      // A typed name that isn't the linked station's means it's no longer that station.
      const unlink =
        current.stationId !== null &&
        input.stationName !== undefined &&
        input.stationName !== current.stationName;
      const row = await tx.fuelEntry.update({
        where: { id },
        data: {
          ...input,
          ...withoutStaleCapture(input),
          ...(unlink && { stationId: null }),
          filledAt,
        },
      });
      await this.expenses.sync(tx, toFuelExpense(row, text));
      await this.vehicles.raiseOdometer(vehicleId, odometerKm, tx);
      if (odometerKm < current.odometerKm) {
        // A corrected typo (84120 → 8412) mustn't leave the vehicle at the wrong reading.
        const { _max } = await tx.fuelEntry.aggregate({
          where: { vehicleId },
          _max: { odometerKm: true },
        });
        await this.vehicles.correctOdometer(vehicleId, current.odometerKm, _max.odometerKm!, tx);
      }
    });
    return this.get(userId, vehicleId, id);
  }

  /**
   * Links the station the user chose (one of theirs, an OpenStreetMap pump or a typed name), or
   * removes the link (null). The fill-up's name and its expense follow; its coordinates never change.
   */
  async setStation(
    userId: string,
    vehicleId: string,
    id: string,
    link: FuelStationLinkValues | null,
  ): Promise<FuelEntry> {
    const text = await this.regional.text(userId);
    await this.prisma.$transaction(async (tx) => {
      assertWritable(await this.vehicles.lockOwned(userId, vehicleId, tx), null);
      const current = await tx.fuelEntry.findFirst({ where: { id, userId, vehicleId } });
      if (!current) throw new NotFoundException(NOT_FOUND);
      // Removing a link that isn't there keeps a typed name.
      if (!link && !current.stationId) return;
      const station = link && (await this.stations.resolve(tx, userId, link, current));
      const row = await tx.fuelEntry.update({
        where: { id },
        data: { stationId: station?.id ?? null, stationName: station?.name ?? null },
      });
      await this.expenses.sync(tx, toFuelExpense(row, text));
    });
    return this.get(userId, vehicleId, id);
  }

  /**
   * Removes its expense too. Mileage around it is recomputed on the next read. The vehicle keeps
   * its odometer: deleting a
   * record (often a duplicate) doesn't mean the car didn't drive; a wrong reading is fixed by editing.
   */
  async remove(userId: string, vehicleId: string, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // Same rules as the other writes: owned, not archived, one write at a time per vehicle.
      assertWritable(await this.vehicles.lockOwned(userId, vehicleId, tx), null);
      const { count } = await tx.fuelEntry.deleteMany({ where: { id, userId, vehicleId } });
      if (count === 0) throw new NotFoundException(NOT_FOUND);
      await this.expenses.remove(tx, "FUEL", id);
    });
  }

  // shortcut: loads the vehicle's whole history (mileage needs it); page the list response
  // when histories reach the thousands.
  private rows(userId: string, vehicleId: string) {
    return this.prisma.fuelEntry.findMany({ where: { userId, vehicleId } });
  }

  private async history(userId: string, vehicleId: string): Promise<FuelEntry[]> {
    const rows = (await this.rows(userId, vehicleId)).sort(byHistoryOrder);
    const { perFill } = computeMileage(rows);
    return rows.map((row) => toFuelEntry(row, perFill.get(row.id)!)).reverse();
  }
}

/** Accuracy and capture time describe the position: they go when it goes. */
function withoutStaleCapture(input: { latitude?: number | null }) {
  return input.latitude === null ? { locationAccuracyM: null, locationCapturedAt: null } : {};
}

/** Archived vehicles are read-only (no adds, edits or deletes); a vehicle only takes its fuels. */
function assertWritable(vehicle: VehicleRow, fuelType: FuelType | null) {
  if (vehicle.archivedAt) {
    throw new ConflictException("This vehicle is archived. Restore it to change its fill-ups.");
  }
  if (fuelType && !FUELS_FOR_VEHICLE[vehicle.fuelType].includes(fuelType)) {
    throw new BadRequestException({
      message: "Check the fuel type.",
      details: [{ field: "fuelType", message: "This vehicle doesn't take this fuel" }],
    });
  }
}

/**
 * One odometer history: a reading can't be below an earlier fill-up's or above a later one's.
 * Equal readings are allowed (a top-up at the same stop). The fix is to correct the reading or date.
 */
async function assertOdometerInOrder(
  tx: Prisma.TransactionClient,
  vehicleId: string,
  filledAt: Date,
  odometerKm: number,
  { distance, formatter }: TextFormat,
  exceptId?: string,
) {
  const others = { vehicleId, ...(exceptId && { NOT: { id: exceptId } }) };
  const [before, after] = await Promise.all([
    tx.fuelEntry.findFirst({
      where: { ...others, filledAt: { lte: filledAt } },
      orderBy: [{ filledAt: "desc" }, { odometerKm: "desc" }],
    }),
    tx.fuelEntry.findFirst({
      where: { ...others, filledAt: { gt: filledAt } },
      orderBy: [{ filledAt: "asc" }, { odometerKm: "asc" }],
    }),
  ]);
  const clash =
    before && odometerKm < before.odometerKm
      ? `Lower than ${distance(before.odometerKm)}, recorded on ${formatter.date(before.filledAt)}. Check the reading or the date.`
      : after && odometerKm > after.odometerKm
        ? `Higher than ${distance(after.odometerKm)}, recorded later on ${formatter.date(after.filledAt)}. Check the reading or the date.`
        : null;
  if (clash) {
    throw new ConflictException({
      message: "This odometer reading is out of order with your other fill-ups.",
      details: [{ field: "odometerKm", message: clash }],
    });
  }
}
