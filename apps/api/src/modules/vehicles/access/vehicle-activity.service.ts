import type {
  ActivityAction,
  ActivityArea,
  PaginationQuery,
  VehicleActivity,
  VehicleContributor,
  VehicleRole,
} from "@automate/shared";
import { ACTIVITY_AREAS, canOnVehicle, pageMeta, type VehiclePermission } from "@automate/shared";
import { Injectable } from "@nestjs/common";

import { pageArgs, Paginated } from "@/common/pagination/paginated";
import { PrismaService } from "@/database/prisma.service";
import type { Prisma } from "@/generated/prisma/client";

import { VehicleAccessService } from "./vehicle-access.service";

export interface ActivityEntry {
  vehicleId: string;
  actorId: string;
  action: ActivityAction;
  area: ActivityArea;
  recordId?: string | null;
  subject?: string | null;
  amount?: string | null;
  role?: VehicleRole | null;
}

/** Who did what on a vehicle (`vehicle_activity`, append-only). */
@Injectable()
export class VehicleActivityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: VehicleAccessService,
  ) {}

  /** Membership and ownership changes pass their transaction, so the trail can't miss one. */
  async record(entry: ActivityEntry, db: Prisma.TransactionClient = this.prisma): Promise<void> {
    if (entry.action === "created" && entry.recordId) {
      // The same save sent again (an offline replay) is one event.
      const { vehicleId, recordId, action } = entry;
      if (await db.vehicleActivity.count({ where: { vehicleId, recordId, action } })) return;
    }
    await db.vehicleActivity.create({
      data: { ...entry, subject: entry.subject?.slice(0, 200) ?? null },
    });
  }

  /** Newest first, only the areas the reader's role may see. */
  async list(
    userId: string,
    vehicleId: string,
    query: PaginationQuery,
  ): Promise<Paginated<VehicleActivity>> {
    const { role } = await this.access.require(userId, vehicleId, "vehicle.read");
    const area = {
      in: ACTIVITY_AREAS.filter((name) =>
        canOnVehicle(
          role,
          name === "sharing" ? "vehicle.members.read" : (`${name}.read` as VehiclePermission),
        ),
      ),
    };
    const mayInvite = canOnVehicle(role, "vehicle.members.invite");
    const where = { vehicleId, area };
    const [rows, total] = await Promise.all([
      this.prisma.vehicleActivity.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        ...pageArgs(query),
      }),
      this.prisma.vehicleActivity.count({ where }),
    ]);
    const names = await this.names(rows.map((row) => row.actorId));
    return new Paginated(
      rows.map((row) => {
        const name = names.get(row.actorId);
        return {
          id: row.id,
          action: row.action as ActivityAction,
          area: row.area as ActivityArea,
          actor: name ? { userId: row.actorId, name } : null,
          // An address someone was invited by is for those who manage members.
          subject: row.subject?.includes("@") && !mayInvite ? null : row.subject,
          amount: row.amount?.toFixed(2) ?? null,
          role: row.role as VehicleRole | null,
          createdAt: row.createdAt.toISOString(),
        };
      }),
      pageMeta(query, total),
    );
  }

  /** Everyone who may be named on this vehicle's records: its people now and those before. */
  async contributors(
    userId: string,
    vehicleId: string,
    query: PaginationQuery,
  ): Promise<Paginated<VehicleContributor>> {
    const { ownerId } = await this.access.require(userId, vehicleId, "vehicle.members.read");
    const [members, actors, transfers] = await Promise.all([
      this.prisma.vehicleMember.findMany({ where: { vehicleId }, select: { userId: true } }),
      this.prisma.vehicleActivity.findMany({
        where: { vehicleId },
        distinct: ["actorId"],
        select: { actorId: true },
      }),
      // Records older than the history were the earlier owners'.
      this.prisma.vehicleTransfer.findMany({
        where: { vehicleId, status: "ACCEPTED" },
        select: { fromUserId: true },
      }),
    ]);
    const names = await this.names([
      ownerId,
      ...members.map((row) => row.userId),
      ...actors.map((row) => row.actorId),
      ...transfers.map((row) => row.fromUserId),
    ]);
    return Paginated.of(
      [...names].map(([id, name]) => ({ userId: id, name })),
      query,
    );
  }

  private async names(ids: string[]): Promise<Map<string, string>> {
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: { id: true, name: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    });
    return new Map(users.map((user) => [user.id, user.name]));
  }
}
