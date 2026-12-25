import { createHash, randomBytes } from "node:crypto";

import {
  type CreateInvitationValues,
  INVITATION_EXPIRY_DAYS,
  manageableRoles,
  MAX_VEHICLE_MEMBERS,
  pageMeta,
  type SharingListQuery,
  VEHICLE_ROLE_LABELS,
  type VehicleInvitation,
} from "@automate/shared";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import { pageArgs, Paginated } from "@/common/pagination/paginated";
import type { Env } from "@/config/env.validation";
import { PrismaService } from "@/database/prisma.service";
import { EmailService } from "@/email/email.service";
import type { Prisma } from "@/generated/prisma/client";
import { VehicleAccessService } from "@/modules/vehicles/access/vehicle-access.service";
import { VehicleActivityService } from "@/modules/vehicles/access/vehicle-activity.service";
import { RegionalService } from "@/regional/regional.service";

import { lockVehicle, nameOf, tell } from "./sharing-events";

const NOT_FOUND = "Invitation not found";
const GONE = "This invitation is no longer open. Ask for a new one.";
const DAY_MS = 24 * 60 * 60 * 1000;
/** New invitations one person can send in a day, over all their vehicles. */
const DAILY_LIMIT = 30;
const RESEND_COOLDOWN_MS = 60 * 1000;

const WITH = {
  vehicle: true,
  invitedBy: { select: { name: true } },
} as const satisfies Prisma.VehicleInvitationInclude;
type Row = Prisma.VehicleInvitationGetPayload<{ include: typeof WITH }>;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const newSecret = () => {
  const token = randomBytes(32).toString("base64url");
  return {
    token,
    stored: {
      tokenHash: hash(token),
      sentAt: new Date(),
      expiresAt: new Date(Date.now() + INVITATION_EXPIRY_DAYS * DAY_MS),
    },
  };
};
const tooMany = (message: string) => new HttpException(message, HttpStatus.TOO_MANY_REQUESTS);

/**
 * Invitations to share a vehicle (docs/architecture/vehicle-sharing.md §4). The link's secret is
 * stored only as a hash, and it only opens the invitation: answering needs the account whose
 * verified email was invited. The inviter gets the same answer whether that account exists or not.
 */
@Injectable()
export class InvitationsService {
  private readonly logger = new Logger(InvitationsService.name);
  private readonly webUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: VehicleAccessService,
    private readonly activity: VehicleActivityService,
    private readonly regional: RegionalService,
    private readonly email: EmailService,
    config: ConfigService<Env, true>,
  ) {
    this.webUrl = config.get("APP_WEB_URL", { infer: true }).replace(/\/$/, "");
  }

  async create(
    userId: string,
    vehicleId: string,
    { email: typed, role }: CreateInvitationValues,
  ): Promise<VehicleInvitation> {
    const email = typed.toLowerCase();
    const { token, stored } = newSecret();
    const row = await this.prisma.$transaction(async (tx) => {
      await lockVehicle(tx, vehicleId);
      const scope = await this.access.require(userId, vehicleId, "vehicle.members.invite", tx);
      if (!manageableRoles(scope.role).includes(role)) {
        throw new ForbiddenException("You can only invite people to roles below your own.");
      }
      if (scope.vehicle.archivedAt) {
        throw new ConflictException("This vehicle is archived. Restore it before sharing it.");
      }
      const people = await tx.user.findMany({
        where: {
          email,
          OR: [{ id: scope.ownerId }, { vehicleMemberships: { some: { vehicleId } } }],
        },
        select: { id: true },
      });
      if (people.length) throw new ConflictException("They already have access to this vehicle.");
      const now = new Date();
      // One past its date makes room for a new one.
      await tx.vehicleInvitation.updateMany({
        where: { vehicleId, email, status: "PENDING", expiresAt: { lte: now } },
        data: { status: "REVOKED", decidedAt: now },
      });
      const [members, open, same, today] = await Promise.all([
        tx.vehicleMember.count({ where: { vehicleId } }),
        tx.vehicleInvitation.count({
          where: { vehicleId, status: "PENDING", expiresAt: { gt: now } },
        }),
        tx.vehicleInvitation.count({ where: { vehicleId, email, status: "PENDING" } }),
        tx.vehicleInvitation.count({
          where: { invitedById: userId, createdAt: { gt: new Date(now.getTime() - DAY_MS) } },
        }),
      ]);
      if (same) {
        throw new ConflictException("They already have an invitation waiting. Resend that one.");
      }
      if (members + open >= MAX_VEHICLE_MEMBERS) {
        throw new ConflictException(
          `A vehicle can be shared with ${MAX_VEHICLE_MEMBERS} people, open invitations included.`,
        );
      }
      if (today >= DAILY_LIMIT) {
        throw tooMany("You've sent a lot of invitations today. Try again tomorrow.");
      }
      const created = await tx.vehicleInvitation.create({
        data: { vehicleId, invitedById: userId, email, role, ...stored },
        include: WITH,
      });
      await this.activity.record(
        {
          vehicleId,
          actorId: userId,
          action: "member.invited",
          area: "sharing",
          subject: email,
          role,
        },
        tx,
      );
      return created;
    });
    this.logger.log(`Invitation ${row.id} created`);
    return this.send(row, token);
  }

  /** A fresh link and date; the earlier link stops working. */
  async resend(userId: string, id: string): Promise<VehicleInvitation> {
    const { token, stored } = newSecret();
    const row = await this.prisma.$transaction(async (tx) => {
      const current = await this.managed(tx, userId, id);
      if (Date.now() - current.sentAt.getTime() < RESEND_COOLDOWN_MS) {
        throw tooMany("You've just sent this one. Wait a minute before sending it again.");
      }
      return tx.vehicleInvitation.update({ where: { id }, data: stored, include: WITH });
    });
    return this.send(row, token);
  }

  async revoke(userId: string, id: string): Promise<VehicleInvitation> {
    return this.prisma.$transaction(async (tx) => {
      const current = await this.managed(tx, userId, id);
      const row = await tx.vehicleInvitation.update({
        where: { id },
        data: { status: "REVOKED", decidedAt: new Date() },
        include: WITH,
      });
      await this.activity.record(
        {
          vehicleId: row.vehicleId,
          actorId: userId,
          action: "member.revoked",
          area: "sharing",
          subject: row.email,
          role: row.role,
        },
        tx,
      );
      const invitee = await tx.user.findUnique({
        where: { email: row.email },
        select: { id: true },
      });
      if (invitee && current.expiresAt > new Date()) {
        await tell(tx, [invitee.id], {
          kind: "share.revoked",
          title: `Your invitation to ${nameOf(row.vehicle)} was withdrawn`,
          body: "There's nothing to do. Ask the person who invited you if you still need access.",
          href: "/garage",
          vehicleId: null,
        });
      }
      return this.present(row);
    });
  }

  /** Open and expired ones, newest first: what whoever manages members can resend or revoke. */
  async ofVehicle(
    userId: string,
    vehicleId: string,
    query: SharingListQuery,
  ): Promise<Paginated<VehicleInvitation>> {
    await this.access.require(userId, vehicleId, "vehicle.members.invite");
    return this.page({ vehicleId, status: "PENDING" }, query);
  }

  /** The ones waiting for the signed-in user. */
  async mine(userId: string, query: SharingListQuery): Promise<Paginated<VehicleInvitation>> {
    const email = await this.emailOf(userId);
    return this.page({ email, status: "PENDING", expiresAt: { gt: new Date() } }, query);
  }

  /** What an invitation link opens, for the account it was sent to. */
  async lookup(userId: string, token: string): Promise<VehicleInvitation> {
    const row = await this.prisma.vehicleInvitation.findUnique({
      where: { tokenHash: hash(token) },
      include: WITH,
    });
    if (!row) throw new NotFoundException("This invitation link isn't valid any more.");
    if (row.email !== (await this.emailOf(userId))) {
      throw new ForbiddenException(
        "This invitation was sent to another email address. Sign in with that one to answer it.",
      );
    }
    return this.present(row);
  }

  async accept(userId: string, id: string): Promise<VehicleInvitation> {
    return this.prisma.$transaction(async (tx) => {
      const { row, name } = await this.answerable(tx, userId, id);
      const { vehicleId, role } = row;
      // Whoever sent it may have lost the right to since.
      const inviter = await this.access.scope(row.invitedById, vehicleId, tx);
      if (!inviter || !manageableRoles(inviter.role).includes(role) || row.vehicle.archivedAt) {
        throw new ConflictException(GONE);
      }
      if (await this.access.scope(userId, vehicleId, tx)) {
        throw new ConflictException("You already have access to this vehicle.");
      }
      await this.assertSameCurrency(inviter.ownerId, userId);
      const accepted = await tx.vehicleInvitation.update({
        where: { id },
        data: { status: "ACCEPTED", decidedAt: new Date() },
        include: WITH,
      });
      await tx.vehicleMember.create({
        data: { vehicleId, userId, role, invitedById: row.invitedById },
      });
      await this.activity.record(
        {
          vehicleId,
          actorId: userId,
          action: "member.joined",
          area: "sharing",
          subject: name,
          role,
        },
        tx,
      );
      await tell(tx, [row.invitedById, inviter.ownerId], {
        kind: "share.joined",
        title: `${name} joined ${nameOf(row.vehicle)}`,
        body: `They accepted the invitation as ${VEHICLE_ROLE_LABELS[role]}.`,
        href: `/garage/${vehicleId}`,
        vehicleId,
      });
      return this.present(accepted);
    });
  }

  async reject(userId: string, id: string): Promise<VehicleInvitation> {
    return this.prisma.$transaction(async (tx) => {
      const { row, name } = await this.answerable(tx, userId, id);
      const rejected = await tx.vehicleInvitation.update({
        where: { id },
        data: { status: "REJECTED", decidedAt: new Date() },
        include: WITH,
      });
      await this.activity.record(
        {
          vehicleId: row.vehicleId,
          actorId: userId,
          action: "member.declined",
          area: "sharing",
          subject: name,
          role: row.role,
        },
        tx,
      );
      if (await this.access.scope(row.invitedById, row.vehicleId, tx)) {
        await tell(tx, [row.invitedById], {
          kind: "share.declined",
          title: `${name} declined your invitation`,
          body: `They won't be added to ${nameOf(row.vehicle)}.`,
          href: `/garage/${row.vehicleId}`,
          vehicleId: row.vehicleId,
        });
      }
      return this.present(rejected);
    });
  }

  /** An open or expired invitation this user may resend or revoke, under the vehicle's lock. */
  private async managed(tx: Prisma.TransactionClient, userId: string, id: string) {
    const found = await tx.vehicleInvitation.findUnique({ where: { id } });
    // Someone with no role on the vehicle can't tell the invitation exists.
    if (!found || !(await this.access.scope(userId, found.vehicleId, tx))) {
      throw new NotFoundException(NOT_FOUND);
    }
    await lockVehicle(tx, found.vehicleId);
    const scope = await this.access.require(userId, found.vehicleId, "vehicle.members.invite", tx);
    const row = await tx.vehicleInvitation.findUniqueOrThrow({ where: { id } });
    if (!manageableRoles(scope.role).includes(row.role)) {
      throw new ForbiddenException("You can only manage people and roles below your own.");
    }
    if (row.status !== "PENDING") throw new ConflictException(GONE);
    return row;
  }

  /** An open invitation to this user's own email, under the vehicle's lock. */
  private async answerable(tx: Prisma.TransactionClient, userId: string, id: string) {
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    const where = { id, email: user.email.toLowerCase() };
    const found = user.emailVerifiedAt && (await tx.vehicleInvitation.findFirst({ where }));
    if (!found) throw new NotFoundException(NOT_FOUND);
    await lockVehicle(tx, found.vehicleId);
    const row = await tx.vehicleInvitation.findFirst({ where, include: WITH });
    if (!row || row.status !== "PENDING" || row.expiresAt <= new Date()) {
      throw new ConflictException(GONE);
    }
    return { row, name: user.name };
  }

  /** Amounts are never converted, so a member must read them in the currency they're in. */
  private async assertSameCurrency(ownerId: string, userId: string) {
    const accounts = await this.regional.ofMany([ownerId, userId]);
    const theirs = accounts.get(ownerId)!.currency;
    const mine = accounts.get(userId)!.currency;
    if (theirs !== mine) {
      throw new ConflictException(
        `This vehicle's amounts are in ${theirs} and your account uses ${mine}. AutoMate doesn't convert currencies, so set yours to ${theirs} in Settings to join.`,
      );
    }
  }

  private async page(where: Prisma.VehicleInvitationWhereInput, query: SharingListQuery) {
    const [rows, total] = await Promise.all([
      this.prisma.vehicleInvitation.findMany({
        where,
        include: WITH,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        ...pageArgs(query),
      }),
      this.prisma.vehicleInvitation.count({ where }),
    ]);
    return new Paginated(
      rows.map((row) => this.present(row)),
      pageMeta(query, total),
    );
  }

  private async send(row: Row, token: string): Promise<VehicleInvitation> {
    // After `#`: the secret never reaches a server log or a Referer header.
    const link = `${this.webUrl}/invitation#token=${token}`;
    await this.email.vehicleInvitation(row.email, {
      inviter: row.invitedBy.name,
      vehicle: nameOf(row.vehicle),
      role: VEHICLE_ROLE_LABELS[row.role],
      days: INVITATION_EXPIRY_DAYS,
      link,
    });
    return { ...this.present(row), link };
  }

  private async emailOf(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.emailVerifiedAt) throw new BadRequestException("Verify your email first.");
    return user.email.toLowerCase();
  }

  private present(row: Row): VehicleInvitation {
    const expired = row.status === "PENDING" && row.expiresAt <= new Date();
    return {
      id: row.id,
      vehicleId: row.vehicleId,
      vehicleName: nameOf(row.vehicle),
      registrationNumber: row.vehicle.registrationNumber,
      email: row.email,
      role: row.role,
      invitedBy: row.invitedBy.name,
      status: expired ? "EXPIRED" : row.status,
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      link: null,
    };
  }
}
