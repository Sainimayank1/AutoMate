import { createHash, randomInt, timingSafeEqual } from "node:crypto";

import {
  addDays,
  type CreateTransferValues,
  pageMeta,
  todayIn,
  TRANSFER_CODE_ALPHABET,
  TRANSFER_CODE_LENGTH,
  TRANSFER_EXPIRY_DAYS,
  type TransferListQuery,
  VEHICLE_ROLE_LABELS,
  type VehicleTransfer,
  zonedInstant,
} from "@automate/shared";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";

import { pageArgs, Paginated } from "@/common/pagination/paginated";
import { PrismaService } from "@/database/prisma.service";
import {
  type Prisma,
  TransferStatus,
  type VehicleTransfer as VehicleTransferRow,
} from "@/generated/prisma/client";
import { forgetVehicle, nameOf, tell } from "@/modules/sharing/sharing-events";
import { VehicleAccessService } from "@/modules/vehicles/access/vehicle-access.service";
import { VehicleActivityService } from "@/modules/vehicles/access/vehicle-activity.service";
import { VehiclesService } from "@/modules/vehicles/vehicles.service";
import { RegionalService } from "@/regional/regional.service";

import { handOver } from "./hand-over";

const WITH = {
  fromUser: { select: { name: true, email: true } },
  vehicle: { select: { members: { select: { user: { select: { email: true } } } } } },
} as const satisfies Prisma.VehicleTransferInclude;
type TransferRow = Prisma.VehicleTransferGetPayload<{
  include: typeof WITH;
}>;

const GONE = "This transfer is no longer open.";
const hashCode = (code: string) => createHash("sha256").update(code).digest();
const newCode = () =>
  Array.from({ length: TRANSFER_CODE_LENGTH }, () =>
    TRANSFER_CODE_ALPHABET.charAt(randomInt(TRANSFER_CODE_ALPHABET.length)),
  ).join("");
const fieldError = (field: string, message: string) => ({ message, details: [{ field, message }] });

/**
 * Moving a vehicle to another account (docs/architecture/vehicle-sharing.md §5): the owner offers it
 * to an email address and gets a one-time code to give the recipient; the account with that email
 * accepts or declines with the code within TRANSFER_EXPIRY_DAYS. Nothing changes before that.
 * Accepting gives them the same vehicle, with its id, records, files and authors (hand-over.ts), in
 * one transaction. It's a change in AutoMate only, never the registration (RC) transfer. The sender
 * never learns whether the email has an account.
 */
@Injectable()
export class TransfersService {
  private readonly logger = new Logger(TransfersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly vehicles: VehiclesService,
    private readonly access: VehicleAccessService,
    private readonly activity: VehicleActivityService,
    private readonly regional: RegionalService,
  ) {}

  async create(
    userId: string,
    { vehicleId, email, keepAccessAs, keepMembers }: CreateTransferValues,
  ): Promise<VehicleTransfer> {
    // Only the owner has this permission; a member gets 403, anyone else 404.
    await this.access.require(userId, vehicleId, "vehicle.transfer");
    const toEmail = email.toLowerCase();
    if (toEmail === (await this.emailOf(userId))) {
      throw new BadRequestException(fieldError("email", "That's your own account"));
    }
    // Shown to the sender once; only its hash is kept.
    const code = newCode();
    // Open to the end of the last day on the sender's clock.
    const { timeZone } = await this.regional.of(userId);
    const lastDay = addDays(todayIn(timeZone), TRANSFER_EXPIRY_DAYS);
    const row = await this.prisma.$transaction(async (tx) => {
      // Locked, so two offers sent together can't both be open.
      const vehicle = await this.vehicles.lockOwned(userId, vehicleId, tx);
      const open = await tx.vehicleTransfer.count({
        where: { vehicleId, status: TransferStatus.PENDING, expiresAt: { gt: new Date() } },
      });
      if (open) {
        throw new ConflictException(
          "This vehicle already has a transfer waiting. Cancel it first.",
        );
      }
      const created = await tx.vehicleTransfer.create({
        data: {
          codeHash: hashCode(code).toString("hex"),
          fromUserId: userId,
          vehicleId,
          vehicleName: nameOf(vehicle),
          registrationNumber: vehicle.registrationNumber,
          toEmail,
          keepAccessAs: keepAccessAs ?? null,
          keepMembers,
          expiresAt: new Date(zonedInstant(addDays(lastDay, 1), timeZone).getTime() - 1),
        },
        include: WITH,
      });
      await this.activity.record(
        {
          vehicleId,
          actorId: userId,
          action: "transfer.offered",
          area: "sharing",
          subject: toEmail,
        },
        tx,
      );
      return created;
    });
    this.logger.log(`Transfer ${row.id} offered`);
    return { ...this.present(row, "outgoing"), code };
  }

  async list(userId: string, { direction, vehicleId, ...page }: TransferListQuery) {
    const side: Prisma.VehicleTransferWhereInput =
      direction === "outgoing"
        ? { fromUserId: userId }
        : {
            toEmail: await this.emailOf(userId),
            OR: [{ status: TransferStatus.PENDING }, { toUserId: userId }],
          };
    const where = { ...side, ...(vehicleId && { vehicleId }) };
    const [rows, total] = await Promise.all([
      this.prisma.vehicleTransfer.findMany({
        where,
        include: WITH,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        ...pageArgs(page),
      }),
      this.prisma.vehicleTransfer.count({ where }),
    ]);
    return new Paginated(
      rows.map((row) => this.present(row, direction)),
      pageMeta(page, total),
    );
  }

  /** The recipient takes the vehicle: all of it, or (any check failing) nothing changes. */
  async accept(userId: string, id: string, code: string): Promise<VehicleTransfer> {
    const offer = await this.incoming(userId, id, code);
    const { vehicleId, fromUserId } = offer;
    if (!vehicleId) throw new ConflictException(GONE);
    await this.assertSameCurrency(fromUserId, userId);
    const row = await this.prisma.$transaction(
      async (tx) => {
        // Claimed first, so two accepts (or an accept and a cancel) can't both win.
        const claimed = await tx.vehicleTransfer.updateMany({
          where: { id, status: TransferStatus.PENDING, expiresAt: { gt: new Date() } },
          data: { status: TransferStatus.ACCEPTED, toUserId: userId, decidedAt: new Date() },
        });
        if (!claimed.count) throw new ConflictException(GONE);
        const vehicle = await this.vehicles.lockOwned(fromUserId, vehicleId, tx);
        const { registrationNumber } = vehicle;
        if (await tx.vehicle.count({ where: { userId, registrationNumber } })) {
          throw new ConflictException(
            "A vehicle with this registration is already in your garage.",
          );
        }
        await handOver(tx, { vehicleId, from: fromUserId, to: userId });
        await this.moveAccess(tx, { ...offer, vehicleId }, userId, nameOf(vehicle));
        return tx.vehicleTransfer.findUniqueOrThrow({ where: { id }, include: WITH });
      },
      // A long history is many rows; the vehicle stays locked, so nothing changes meanwhile.
      { timeout: 30_000 },
    );
    this.logger.log(`Transfer ${id} accepted`);
    return this.present(row, "incoming");
  }

  /** Who can open the vehicle once it has its new owner, and telling the people it changes. */
  private async moveAccess(
    tx: Prisma.TransactionClient,
    {
      vehicleId,
      fromUserId,
      keepAccessAs,
      keepMembers,
    }: VehicleTransferRow & { vehicleId: string },
    toUserId: string,
    vehicle: string,
  ) {
    const to = await tx.user.findUniqueOrThrow({ where: { id: toUserId } });
    // The sender's invitations end with their ownership; the new owner is no longer a member.
    await tx.vehicleInvitation.updateMany({
      where: { vehicleId, status: "PENDING" },
      data: { status: "REVOKED", decidedAt: new Date() },
    });
    await tx.vehicleMember.deleteMany({ where: { vehicleId, userId: toUserId } });
    if (!keepMembers) {
      const members = await tx.vehicleMember.findMany({ where: { vehicleId } });
      const ids = members.map((member) => member.userId);
      await tx.vehicleMember.deleteMany({ where: { vehicleId } });
      await forgetVehicle(tx, vehicleId, ids);
      await tell(tx, ids, {
        kind: "share.removed",
        title: `You no longer have access to ${vehicle}`,
        body: "It has a new owner. The records you added stay with the vehicle.",
        href: "/garage",
        vehicleId: null,
      });
    }
    if (keepAccessAs) {
      await tx.vehicleMember.create({
        data: { vehicleId, userId: fromUserId, role: keepAccessAs, invitedById: toUserId },
      });
    } else {
      await forgetVehicle(tx, vehicleId, [fromUserId]);
    }
    await tell(tx, [fromUserId], {
      kind: "transfer.accepted",
      title: `${to.name} now owns ${vehicle}`,
      body: keepAccessAs
        ? `They accepted your transfer. You still have access as ${VEHICLE_ROLE_LABELS[keepAccessAs]}.`
        : "They accepted your transfer. It's no longer in your garage.",
      href: keepAccessAs ? `/garage/${vehicleId}` : "/garage",
      vehicleId: keepAccessAs ? vehicleId : null,
    });
    await this.activity.record(
      {
        vehicleId,
        actorId: toUserId,
        action: "transfer.completed",
        area: "sharing",
        subject: to.name,
      },
      tx,
    );
  }

  async decline(userId: string, id: string, code: string): Promise<VehicleTransfer> {
    await this.incoming(userId, id, code);
    return this.close(userId, id, TransferStatus.DECLINED);
  }

  async cancel(userId: string, id: string): Promise<VehicleTransfer> {
    const row = await this.prisma.vehicleTransfer.findFirst({ where: { id, fromUserId: userId } });
    if (!row) throw new NotFoundException("Transfer not found");
    return this.close(userId, id, TransferStatus.CANCELLED);
  }

  /**
   * Amounts move as they are, never converted: the recipient's account must use the sender's
   * currency, or a ₹40,000 service would read as $40,000.
   */
  private async assertSameCurrency(fromUserId: string, toUserId: string) {
    const accounts = await this.regional.ofMany([fromUserId, toUserId]);
    const from = accounts.get(fromUserId)!.currency;
    const to = accounts.get(toUserId)!.currency;
    if (from !== to) {
      throw new ConflictException(
        `This vehicle's amounts are in ${from} and your account uses ${to}. AutoMate doesn't convert currencies, so it can only move to an account in ${from}.`,
      );
    }
  }

  /**
   * An open transfer to this user's email (404 for anyone else's, as for any record), and the
   * sender's code for it.
   */
  private async incoming(userId: string, id: string, code: string) {
    const row = await this.prisma.vehicleTransfer.findFirst({
      where: { id, toEmail: await this.emailOf(userId) },
    });
    if (!row) throw new NotFoundException("Transfer not found");
    if (row.status !== TransferStatus.PENDING || row.expiresAt <= new Date()) {
      throw new ConflictException(GONE);
    }
    if (!row.codeHash || !timingSafeEqual(Buffer.from(row.codeHash, "hex"), hashCode(code))) {
      throw new BadRequestException(
        fieldError("code", "That code doesn't match. Check it with the sender."),
      );
    }
    return row;
  }

  private async close(userId: string, id: string, status: "DECLINED" | "CANCELLED") {
    const declined = status === TransferStatus.DECLINED;
    return this.prisma.$transaction(async (tx) => {
      const closed = await tx.vehicleTransfer.updateMany({
        where: { id, status: TransferStatus.PENDING },
        data: { status, decidedAt: new Date(), ...(declined && { toUserId: userId }) },
      });
      if (!closed.count) throw new ConflictException(GONE);
      const row = await tx.vehicleTransfer.findUniqueOrThrow({ where: { id }, include: WITH });
      if (row.vehicleId) {
        await this.activity.record(
          {
            vehicleId: row.vehicleId,
            actorId: userId,
            action: declined ? "transfer.declined" : "transfer.cancelled",
            area: "sharing",
            subject: row.toEmail,
          },
          tx,
        );
      }
      if (declined) {
        await tell(tx, [row.fromUserId], {
          kind: "transfer.declined",
          title: `Your transfer of ${row.vehicleName} was declined`,
          body: "You still own it. Nothing has changed.",
          href: row.vehicleId ? `/garage/${row.vehicleId}` : "/garage",
          vehicleId: row.vehicleId,
        });
      }
      return this.present(row, declined ? "incoming" : "outgoing");
    });
  }

  private async emailOf(userId: string) {
    return (
      await this.prisma.user.findUniqueOrThrow({ where: { id: userId } })
    ).email.toLowerCase();
  }

  private present(row: TransferRow, direction: VehicleTransfer["direction"]): VehicleTransfer {
    const expired = row.status === TransferStatus.PENDING && row.expiresAt <= new Date();
    return {
      id: row.id,
      direction,
      vehicleName: row.vehicleName,
      registrationNumber: row.registrationNumber,
      otherParty:
        direction === "incoming"
          ? { name: row.fromUser.name, email: row.fromUser.email }
          : { name: null, email: row.toEmail },
      status: expired ? "EXPIRED" : row.status,
      expiresAt: row.expiresAt.toISOString(),
      decidedAt: row.decidedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      keepAccessAs: row.keepAccessAs,
      membersKept:
        row.keepMembers && row.status === TransferStatus.PENDING
          ? (row.vehicle?.members ?? []).filter(({ user }) => user.email !== row.toEmail).length
          : 0,
      vehicleId:
        direction === "incoming" && row.status === TransferStatus.ACCEPTED ? row.vehicleId : null,
      code: null,
    };
  }
}
