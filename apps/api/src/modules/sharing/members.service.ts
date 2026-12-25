import {
  manageableRoles,
  type MemberRole,
  pageMeta,
  type SharingListQuery,
  VEHICLE_ROLE_LABELS,
  type VehicleMember,
  VehicleRole,
} from "@automate/shared";
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";

import { Paginated } from "@/common/pagination/paginated";
import { PrismaService } from "@/database/prisma.service";
import type { User } from "@/generated/prisma/client";
import { UsersService } from "@/modules/users/users.service";
import {
  roleRefuses,
  VehicleAccessService,
} from "@/modules/vehicles/access/vehicle-access.service";
import { VehicleActivityService } from "@/modules/vehicles/access/vehicle-activity.service";

import { forgetVehicle, lockVehicle, nameOf, tell } from "./sharing-events";

const NOT_A_MEMBER = "They aren't a member of this vehicle.";
const OWNER_STAYS =
  "The owner's place can't be changed here. Transfer the vehicle to give it a new owner.";

/** Who a vehicle is shared with (`vehicle_members`). The owner is `vehicles.user_id`, never a row. */
@Injectable()
export class MembersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: VehicleAccessService,
    private readonly activity: VehicleActivityService,
    private readonly users: UsersService,
  ) {}

  /** The owner, then members in the order they joined. */
  async list(
    userId: string,
    vehicleId: string,
    query: SharingListQuery,
  ): Promise<Paginated<VehicleMember>> {
    const { vehicle, ownerId } = await this.access.require(
      userId,
      vehicleId,
      "vehicle.members.read",
    );
    const [owner, members] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: ownerId } }),
      this.prisma.vehicleMember.findMany({
        where: { vehicleId },
        include: { user: true },
        orderBy: [{ joinedAt: "asc" }, { userId: "asc" }],
      }),
    ]);
    const everyone: { user: User; role: VehicleRole; joinedAt: Date }[] = [
      { user: owner, role: VehicleRole.OWNER, joinedAt: vehicle.createdAt },
      ...members,
    ];
    const page = Paginated.of(everyone, query);
    return new Paginated(
      await Promise.all(
        page.items.map(async ({ user, role, joinedAt }) => {
          const { id, name, email, avatarUrl } = await this.users.profile(user);
          return {
            userId: id,
            name,
            email,
            avatarUrl,
            role,
            joinedAt: joinedAt.toISOString(),
            you: id === userId,
          };
        }),
      ),
      pageMeta(query, everyone.length),
    );
  }

  async setRole(
    userId: string,
    vehicleId: string,
    memberId: string,
    role: MemberRole,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lockVehicle(tx, vehicleId);
      const scope = await this.access.require(
        userId,
        vehicleId,
        "vehicle.members.manage_roles",
        tx,
      );
      if (memberId === scope.ownerId) throw new ConflictException(OWNER_STAYS);
      const member = await tx.vehicleMember.findUnique({
        where: { vehicleId_userId: { vehicleId, userId: memberId } },
        include: { user: { select: { name: true } } },
      });
      if (!member) throw new NotFoundException(NOT_A_MEMBER);
      const mine = manageableRoles(scope.role);
      if (!mine.includes(member.role) || !mine.includes(role)) {
        throw new ForbiddenException("You can only manage people and roles below your own.");
      }
      if (member.role === role) return;
      await tx.vehicleMember.update({
        where: { vehicleId_userId: { vehicleId, userId: memberId } },
        data: { role },
      });
      await this.activity.record(
        {
          vehicleId,
          actorId: userId,
          action: "member.role_changed",
          area: "sharing",
          subject: member.user.name,
          role,
        },
        tx,
      );
      await tell(tx, [memberId], {
        kind: "share.role",
        title: `Your role on ${nameOf(scope.vehicle)} changed`,
        body: `You're now ${VEHICLE_ROLE_LABELS[role]}. It was ${VEHICLE_ROLE_LABELS[member.role]}.`,
        href: `/garage/${vehicleId}`,
        vehicleId,
      });
    });
  }

  /** Removes someone, or lets the signed-in user leave. Their records stay on the vehicle. */
  async remove(userId: string, vehicleId: string, memberId: string): Promise<void> {
    const leaving = memberId === userId;
    await this.prisma.$transaction(async (tx) => {
      await lockVehicle(tx, vehicleId);
      const scope = await this.access.require(
        userId,
        vehicleId,
        leaving ? "vehicle.read" : "vehicle.members.remove",
        tx,
      );
      if (memberId === scope.ownerId) throw new ConflictException(OWNER_STAYS);
      const member = await tx.vehicleMember.findUnique({
        where: { vehicleId_userId: { vehicleId, userId: memberId } },
        include: { user: { select: { name: true } } },
      });
      if (!member) throw new NotFoundException(NOT_A_MEMBER);
      if (!leaving && !manageableRoles(scope.role).includes(member.role)) {
        throw roleRefuses(scope.role);
      }
      await tx.vehicleMember.delete({
        where: { vehicleId_userId: { vehicleId, userId: memberId } },
      });
      await forgetVehicle(tx, vehicleId, [memberId]);
      await this.activity.record(
        {
          vehicleId,
          actorId: userId,
          action: leaving ? "member.left" : "member.removed",
          area: "sharing",
          subject: member.user.name,
        },
        tx,
      );
      const vehicle = nameOf(scope.vehicle);
      if (leaving) {
        await tell(tx, [scope.ownerId], {
          kind: "share.left",
          title: `${member.user.name} left ${vehicle}`,
          body: "They can't see it any more. The records they added stay.",
          href: `/garage/${vehicleId}`,
          vehicleId,
        });
      } else {
        await tell(tx, [memberId], {
          kind: "share.removed",
          title: `You no longer have access to ${vehicle}`,
          body: "Someone who manages it removed you. The records you added stay with the vehicle.",
          href: "/garage",
          vehicleId: null, // no longer theirs to open
        });
      }
    });
  }
}
