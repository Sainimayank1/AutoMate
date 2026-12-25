import {
  canOnVehicle,
  type CreateVehicleValues,
  pageMeta,
  type UpdateVehicleValues,
  type Vehicle,
  type VehicleListQuery,
  type VehiclePhoto,
  VehicleRole,
} from "@automate/shared";
import { ConflictException, Inject, Injectable, Logger, NotFoundException } from "@nestjs/common";

import { pageArgs, Paginated } from "@/common/pagination/paginated";
import { assertUnchanged } from "@/common/sync/preconditions";
import { alreadyCreated } from "@/common/sync/replays";
import { currentActorId } from "@/common/vehicle-scope";
import { PrismaService } from "@/database/prisma.service";
import type {
  Attachment as AttachmentRow,
  Prisma,
  Vehicle as VehicleRow,
} from "@/generated/prisma/client";
import { STORAGE_PROVIDER, type StorageProvider } from "@/storage/storage.provider";

import { OdometerHistoryService } from "./odometer-history.service";
import { toVehicle, toVehicleData } from "./vehicles.mapper";

const NOT_FOUND = "Vehicle not found";
/** Photo links last an hour: lists are refetched long before that. */
const PHOTO_LINK_SECONDS = 60 * 60;

/**
 * Owns the `vehicles` table. `userId` is the account a vehicle belongs to; other users' vehicles are
 * 404. Members of a shared vehicle reach it as its owner's, through `VehicleAccessGuard`.
 */
@Injectable()
export class VehiclesService {
  private readonly logger = new Logger(VehiclesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly history: OdometerHistoryService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  /** Your vehicles and those shared with you: in use (default) or archived, oldest first so pages stay stable. */
  async list(userId: string, { archived, ...page }: VehicleListQuery): Promise<Paginated<Vehicle>> {
    const where: Prisma.VehicleWhereInput = {
      OR: [{ userId }, { members: { some: { userId } } }],
      archivedAt: archived ? { not: null } : null,
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.vehicle.count({ where }),
      this.prisma.vehicle.findMany({
        where,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        ...pageArgs(page),
      }),
    ]);
    return new Paginated(await this.present(rows, userId), pageMeta(page, total));
  }

  async get(userId: string, id: string): Promise<Vehicle> {
    return this.withPhoto(await this.findOwned(userId, id));
  }

  async create(userId: string, input: CreateVehicleValues): Promise<Vehicle> {
    // A retried save (same client id) returns the vehicle it already made, before the plate check.
    const replayed = await alreadyCreated(this.prisma, userId, input.id, (clientId) =>
      this.prisma.vehicle.findFirst({ where: { id: clientId, userId }, select: { id: true } }),
    );
    if (replayed) return this.withPhoto(await this.findOwned(userId, replayed));
    await this.assertRegistrationFree(userId, input.registrationNumber);
    const row = await this.prisma.vehicle.create({
      data: { ...(toVehicleData(input) as Prisma.VehicleUncheckedCreateInput), userId },
    });
    return this.withPhoto(row);
  }

  async update(
    userId: string,
    id: string,
    input: UpdateVehicleValues,
    expected?: Date,
  ): Promise<Vehicle> {
    // Locked like the other writes to a vehicle, so If-Match can't miss a change made meanwhile.
    const row = await this.prisma.$transaction(async (tx) => {
      const current = await this.lockOwned(userId, id, tx);
      assertUnchanged(current, expected);
      if (input.registrationNumber && input.registrationNumber !== current.registrationNumber) {
        await this.assertRegistrationFree(userId, input.registrationNumber, id);
      }
      return tx.vehicle.update({ where: { id }, data: toVehicleData(input) });
    });
    return this.withPhoto(row);
  }

  /** Hides the vehicle from the switcher and lists; every record is kept. Idempotent. */
  async archive(userId: string, id: string): Promise<Vehicle> {
    const current = await this.findOwned(userId, id);
    if (current.archivedAt) return this.withPhoto(current);
    return this.withPhoto(
      await this.prisma.vehicle.update({ where: { id }, data: { archivedAt: new Date() } }),
    );
  }

  async restore(userId: string, id: string): Promise<Vehicle> {
    await this.findOwned(userId, id);
    return this.withPhoto(
      await this.prisma.vehicle.update({ where: { id }, data: { archivedAt: null } }),
    );
  }

  /** Permanent. Records that reference the vehicle (fuel, expenses…) are removed with it by cascade. */
  async remove(userId: string, id: string, expected?: Date): Promise<void> {
    const { count } = await this.prisma.vehicle.deleteMany({
      where: { id, userId, ...(expected && { updatedAt: expected }) },
    });
    if (count === 0) {
      const current = await this.prisma.vehicle.findFirst({ where: { id, userId } });
      assertUnchanged(current, expected);
      throw new NotFoundException(NOT_FOUND);
    }
  }

  private async withPhoto(row: VehicleRow): Promise<Vehicle> {
    return (await this.present([row], currentActorId() ?? row.userId))[0]!;
  }

  /**
   * The vehicles as `viewerId` may see them: their photo, the viewer's role, and without the
   * purchase price (needs `finance.read`) or the VIN and engine number (they're on the papers:
   * `documents.read`).
   */
  private async present(rows: VehicleRow[], viewerId: string): Promise<Vehicle[]> {
    if (!rows.length) return [];
    const [vehicles, members, owners] = await Promise.all([
      this.withPhotos(rows),
      this.prisma.vehicleMember.findMany({
        where: { vehicleId: { in: rows.map((row) => row.id) } },
        select: { vehicleId: true, userId: true, role: true },
      }),
      this.prisma.user.findMany({
        where: { id: { in: rows.map((row) => row.userId).filter((id) => id !== viewerId) } },
        select: { id: true, name: true },
      }),
    ]);
    return vehicles.map((vehicle, index) => {
      const { userId: ownerId } = rows[index]!;
      const people = members.filter((member) => member.vehicleId === vehicle.id);
      const role =
        ownerId === viewerId
          ? VehicleRole.OWNER
          : (people.find((member) => member.userId === viewerId)?.role ?? VehicleRole.VIEWER);
      return {
        ...vehicle,
        ...(!canOnVehicle(role, "finance.read") && { purchasePrice: null }),
        ...(!canOnVehicle(role, "documents.read") && { vin: null, engineNumber: null }),
        access: {
          role,
          ownerName: owners.find((owner) => owner.id === ownerId)?.name ?? null,
          memberCount: people.length,
        },
      };
    });
  }

  /** The vehicles with their photos (the newest confirmed one each), in one query. */
  private async withPhotos(rows: VehicleRow[]): Promise<Vehicle[]> {
    const files = rows.length
      ? await this.prisma.attachment.findMany({
          where: { vehicleId: { in: rows.map((row) => row.id) }, confirmedAt: { not: null } },
          orderBy: { createdAt: "desc" },
        })
      : [];
    const photos = new Map<string, AttachmentRow>();
    for (const file of files) if (!photos.has(file.vehicleId!)) photos.set(file.vehicleId!, file);
    return Promise.all(
      rows.map(async (row) => toVehicle(row, await this.photo(photos.get(row.id)))),
    );
  }

  /** Links to the photo and its preview; none when storage can't sign them (no bucket set up). */
  private async photo(file: AttachmentRow | undefined): Promise<VehiclePhoto | null> {
    if (!file) return null;
    try {
      const [url, thumbnailUrl] = await Promise.all([
        this.storage.createDownloadUrl(file.key, PHOTO_LINK_SECONDS, file.fileName),
        this.storage.createDownloadUrl(
          file.thumbKey ?? file.key,
          PHOTO_LINK_SECONDS,
          file.fileName,
        ),
      ]);
      return { id: file.id, url, thumbnailUrl };
    } catch (error) {
      this.logger.warn(`No photo link for vehicle ${file.vehicleId}: ${String(error)}`);
      return null;
    }
  }

  /** The user's vehicle row, or 404. Also used by modules that record against a vehicle. */
  async findOwned(
    userId: string,
    id: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<VehicleRow> {
    const row = await db.vehicle.findFirst({ where: { id, userId } });
    if (!row) throw new NotFoundException(NOT_FOUND);
    return row;
  }

  /**
   * `findOwned` inside a transaction, holding the row lock until it commits, so concurrent writes
   * to the vehicle's records (e.g. two fuel entries checking the odometer order) run one at a time.
   */
  async lockOwned(userId: string, id: string, tx: Prisma.TransactionClient): Promise<VehicleRow> {
    await tx.$queryRaw`SELECT 1 FROM vehicles WHERE id = ${id}::uuid AND user_id = ${userId}::uuid FOR UPDATE`;
    return this.findOwned(userId, id, tx);
  }

  /**
   * A reading another module raised the odometer to was corrected down: follow it to the highest
   * reading still recorded anywhere (`toKm` or higher: the one odometer history), but only if the
   * vehicle still shows the old reading.
   * shortcut: can land below a reading typed in Garage when a back-logged record is corrected,
   * and stays put when no reading is left; Garage keeps no reading history of its own.
   */
  async correctOdometer(
    id: string,
    fromKm: number,
    toKm: number,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const highest = Math.max(toKm, (await this.history.highest(tx, id)) ?? 0);
    // No reading left anywhere: keep what the vehicle shows rather than guess (never 0).
    if (highest === 0 || highest >= fromKm) return;
    await tx.vehicle.updateMany({
      where: { id, odometerKm: fromKm },
      data: { odometerKm: highest },
    });
  }

  /** A newer reading from another module (fuel, service, trips): raise, never lower. */
  async raiseOdometer(id: string, km: number, tx: Prisma.TransactionClient): Promise<void> {
    await tx.vehicle.updateMany({
      where: { id, odometerKm: { lt: km } },
      data: { odometerKm: km },
    });
  }

  /** Archived vehicles count too: a registration belongs to one vehicle per user. */
  private async assertRegistrationFree(
    userId: string,
    registrationNumber: string,
    exceptId?: string,
  ) {
    const clash = await this.prisma.vehicle.findFirst({
      where: { userId, registrationNumber, ...(exceptId && { NOT: { id: exceptId } }) },
      select: { archivedAt: true },
    });
    if (!clash) return;
    const message = clash.archivedAt
      ? "An archived vehicle in your garage already has this registration. Restore it instead."
      : "A vehicle in your garage already has this registration.";
    // A concurrent duplicate still hits the unique index (P2002 → 409).
    throw new ConflictException({
      message,
      details: [{ field: "registrationNumber", message }],
    });
  }
}
