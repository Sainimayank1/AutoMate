import {
  canOnVehicle,
  VEHICLE_ROLE_LABELS,
  type VehiclePermission,
  VehicleRole,
} from "@automate/shared";
import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";

import type { VehicleScope } from "@/common/vehicle-scope";
import { PrismaService } from "@/database/prisma.service";
import type { Prisma, Vehicle } from "@/generated/prisma/client";

const NOT_FOUND = "Vehicle not found";

export const roleRefuses = (role: VehicleRole) =>
  new ForbiddenException(
    `You're ${role === VehicleRole.ADMIN ? "an" : "a"} ${VEHICLE_ROLE_LABELS[role].toLowerCase()} on this vehicle, and that role can't do this.`,
  );

/** Who may do what on a vehicle: the only place a user's role is looked up. */
@Injectable()
export class VehicleAccessService {
  constructor(private readonly prisma: PrismaService) {}

  /** The user's role on the vehicle; null when it isn't theirs or shared with them. */
  async scope(
    userId: string,
    vehicleId: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<VehicleScope | null> {
    const row = await db.vehicle.findUnique({
      where: { id: vehicleId },
      select: { id: true, userId: true, members: { where: { userId }, select: { role: true } } },
    });
    const role = row?.userId === userId ? VehicleRole.OWNER : row?.members[0]?.role;
    return row && role ? { vehicleId: row.id, ownerId: row.userId, role } : null;
  }

  /** The vehicle if the user's role allows it: 404 when they can't know it exists, else 403. */
  async require(
    userId: string,
    vehicleId: string,
    permission: VehiclePermission,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<VehicleScope & { vehicle: Vehicle }> {
    const scope = await this.scope(userId, vehicleId, db);
    if (!scope) throw new NotFoundException(NOT_FOUND);
    if (!canOnVehicle(scope.role, permission)) throw roleRefuses(scope.role);
    return {
      ...scope,
      vehicle: await db.vehicle.findUniqueOrThrow({ where: { id: vehicleId } }),
    };
  }

  /** Vehicles in use that others share with the user, where their role has the permission. */
  async sharedWith(userId: string, permission: VehiclePermission): Promise<VehicleScope[]> {
    const rows = await this.prisma.vehicleMember.findMany({
      where: { userId, vehicle: { archivedAt: null } },
      select: { role: true, vehicleId: true, vehicle: { select: { userId: true } } },
    });
    return rows
      .filter((row) => canOnVehicle(row.role, permission))
      .map((row) => ({ vehicleId: row.vehicleId, ownerId: row.vehicle.userId, role: row.role }));
  }
}
