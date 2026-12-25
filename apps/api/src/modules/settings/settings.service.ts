import { randomUUID } from "node:crypto";

import {
  type ChangeEmailValues,
  type ChangePasswordValues,
  type ConfirmEmailChangeValues,
  type CreateAvatarUploadValues,
  DEFAULT_REGIONAL,
  DEFAULT_REMINDER_TIMING,
  type DeleteAccountValues,
  MAX_AVATAR_BYTES,
  type NotificationPreferences,
  pageMeta,
  type PaginationQuery,
  type SessionInfo,
  ThemePreference,
  type UpdatePreferencesValues,
  type UpdateProfileValues,
  type UploadSlot,
  type UserPreferences,
  type UserProfile,
  type VerificationSent,
} from "@automate/shared";
import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";

import { pageArgs, Paginated } from "@/common/pagination/paginated";
import { PrismaService } from "@/database/prisma.service";
import { EmailService } from "@/email/email.service";
import {
  EmailDigestStatus,
  type Prisma,
  TransferStatus,
  type User,
  type UserPreference,
} from "@/generated/prisma/client";
import { BREACHED_PASSWORD_MESSAGE } from "@/modules/auth/auth.constants";
import { codeError } from "@/modules/auth/auth.service";
import { AuthCodesService } from "@/modules/auth/auth-codes.service";
import { deviceName } from "@/modules/auth/device";
import { PasswordService } from "@/modules/auth/password.service";
import { PwnedPasswordsService } from "@/modules/auth/pwned-passwords.service";
import { UsersService } from "@/modules/users/users.service";
import { VehicleAccessService } from "@/modules/vehicles/access/vehicle-access.service";
import { toRegional } from "@/regional/regional.service";
import { RegionalService } from "@/regional/regional.service";
import { SIGNATURE_BYTES, sniffType } from "@/storage/file-signature";
import { STORAGE_PROVIDER, type StorageProvider } from "@/storage/storage.provider";
import { StorageSweepService } from "@/storage/storage-sweep.service";

const UPLOAD_SECONDS = 10 * 60;
const fieldError = (field: string, message: string) => ({ message, details: [{ field, message }] });
const DEFAULT_NOTIFICATIONS: NotificationPreferences = {
  enabled: true,
  documents: true,
  maintenance: true,
  payments: true,
  trips: true,
  fuel: true,
  monthlySummary: false,
  email: false,
};

/**
 * Settings & personalisation (M11, docs/architecture/settings.md): the profile and its photo,
 * preferences that follow the user across devices, reminder switches (read by Notifications), the
 * password, signed-in devices and deleting the account.
 */
@Injectable()
export class SettingsService {
  private readonly logger = new Logger(SettingsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
    private readonly passwords: PasswordService,
    private readonly pwned: PwnedPasswordsService,
    private readonly codes: AuthCodesService,
    private readonly access: VehicleAccessService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    private readonly sweep: StorageSweepService,
    private readonly email: EmailService,
    private readonly regional: RegionalService,
  ) {}

  /** The name. The email changes with a code from the new inbox (requestEmailChange). */
  async updateProfile(userId: string, values: UpdateProfileValues): Promise<UserProfile> {
    await this.user(userId);
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { name: values.name },
    });
    this.logger.log(`Profile of user ${userId} updated`);
    return this.users.profile(updated);
  }

  /**
   * Changing the email, step 1: the current password and a free address, then a code to the new
   * inbox. The sign-in email stays the same until the code comes back (confirmEmailChange).
   */
  async requestEmailChange(userId: string, values: ChangeEmailValues): Promise<VerificationSent> {
    this.email.assertAvailable();
    const user = await this.user(userId);
    await this.checkPassword(user, values.currentPassword, "currentPassword");
    if (values.email === user.email) {
      throw new BadRequestException(fieldError("email", "That's already your email"));
    }
    if (await this.users.findByEmail(values.email)) {
      throw new ConflictException(fieldError("email", "An account with this email already exists"));
    }
    const code = await this.codes.issueOtp(userId, "CHANGE_EMAIL", values.email);
    if (!code) {
      // On cooldown: the code already sent still works, but only for the address it was sent to.
      if ((await this.codes.openEmail(userId, "CHANGE_EMAIL")) === values.email) {
        return { email: values.email, sent: true };
      }
      throw new HttpException(
        "Wait a minute before asking for another code.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return { email: values.email, sent: await this.email.emailChangeCode(values.email, code) };
  }

  /** Step 2: the code proves the new inbox; the old address is told about the change. */
  async confirmEmailChange(
    userId: string,
    { otp }: ConfirmEmailChangeValues,
  ): Promise<UserProfile> {
    const user = await this.user(userId);
    const check = await this.codes.useOtp(userId, "CHANGE_EMAIL", otp);
    if (!check.ok) throw codeError(check);
    const email = check.email!;
    // Someone may have registered it since the code went out; the unique index has the last word.
    if (await this.users.findByEmail(email)) {
      throw new ConflictException({ message: "An account with this email already exists." });
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      // Offers addressed to the old email aren't this account's any more.
      await closeOffersTo(tx, user.email);
      return tx.user.update({
        where: { id: userId },
        data: { email, emailVerifiedAt: new Date() },
      });
    });
    this.logger.log(`Email of user ${userId} changed`);
    void this.email.emailChanged(user.email, email, new Date(), await this.regional.text(userId));
    return this.users.profile(updated);
  }

  /**
   * A slot for a new photo, straight to storage; confirmed before it replaces the old one. The key
   * gets a row before it's signed, so an upload that's never confirmed is still swept.
   */
  async createAvatarUpload(userId: string, values: CreateAvatarUploadValues): Promise<UploadSlot> {
    const key = `users/${userId}/${randomUUID()}`;
    // One pending photo per user: earlier unconfirmed slots go (the trigger queues their keys).
    await this.prisma.$transaction([
      this.prisma.avatarUpload.deleteMany({ where: { userId, confirmedAt: null } }),
      this.prisma.avatarUpload.create({ data: { userId, key } }),
    ]);
    this.sweep.soon();
    const { url, headers } = await this.storage.createUploadUrl({
      key,
      contentType: values.contentType,
      maxBytes: values.size,
      expiresInSeconds: UPLOAD_SECONDS,
    });
    // The key is the upload's id: confirming checks it's under this user's prefix.
    return {
      fileId: key.split("/")[2]!,
      url,
      headers,
      expiresAt: new Date(Date.now() + UPLOAD_SECONDS * 1000).toISOString(),
    };
  }

  /** The upload arrived and is a photo: it becomes the profile photo and the old one goes. */
  async confirmAvatar(userId: string, fileId: string): Promise<UserProfile> {
    const key = `users/${userId}/${fileId}`;
    // Only a slot this user was given and hasn't used: never an attachment or document file.
    const pending = await this.prisma.avatarUpload.findFirst({
      where: { userId, key, confirmedAt: null },
    });
    const size = pending ? await this.storage.size(key) : null;
    if (!pending || size === null) {
      throw new BadRequestException(
        fieldError("file", "The photo didn't arrive. Upload it again."),
      );
    }
    const type = sniffType(await this.storage.head(key, SIGNATURE_BYTES));
    if (
      !type ||
      !["image/jpeg", "image/png", "image/webp"].includes(type) ||
      size > MAX_AVATAR_BYTES
    ) {
      // Deleting the row queues the key too, so a later PUT on the same slot is still reclaimed.
      await this.prisma.avatarUpload.delete({ where: { id: pending.id } });
      await this.forget([key]);
      throw new BadRequestException(
        fieldError("file", "Use a JPEG, PNG or WebP photo of 5 MB or less."),
      );
    }
    const before = await this.user(userId);
    const [, updated] = await this.prisma.$transaction([
      // The previous photo's row goes (the trigger queues it); this one becomes the photo.
      this.prisma.avatarUpload.deleteMany({ where: { userId, confirmedAt: { not: null } } }),
      this.prisma.user.update({ where: { id: userId }, data: { avatarKey: key } }),
      this.prisma.avatarUpload.update({
        where: { id: pending.id },
        data: { confirmedAt: new Date() },
      }),
    ]);
    if (before.avatarKey && before.avatarKey !== key) await this.forget([before.avatarKey]);
    return this.users.profile(updated);
  }

  async removeAvatar(userId: string): Promise<UserProfile> {
    const before = await this.user(userId);
    const [, updated] = await this.prisma.$transaction([
      this.prisma.avatarUpload.deleteMany({ where: { userId, confirmedAt: { not: null } } }),
      this.prisma.user.update({ where: { id: userId }, data: { avatarKey: null } }),
    ]);
    if (before.avatarKey) await this.forget([before.avatarKey]);
    return this.users.profile(updated);
  }

  /** The user's preferences (the defaults until they change one). */
  async preferences(userId: string): Promise<UserPreferences> {
    const [row, lastEmail] = await Promise.all([
      this.prisma.userPreference.findUnique({ where: { userId } }),
      this.lastEmail(userId),
    ]);
    return toPreferences(row, lastEmail);
  }

  async updatePreferences(
    userId: string,
    values: UpdatePreferencesValues,
  ): Promise<UserPreferences> {
    if (values.defaultVehicleId) {
      await this.access.require(userId, values.defaultVehicleId, "vehicle.read");
    }
    if (values.regional?.currency) await this.assertCurrencyFree(userId, values.regional.currency);
    const notifications = values.notifications ?? {};
    // Turning the email on starts it from now (no backlog); turning it off forgets that start.
    let notifyEmailSince: Date | null | undefined;
    if (notifications.email !== undefined) {
      const before = await this.prisma.userPreference.findUnique({
        where: { userId },
        select: { notifyEmail: true },
      });
      if (notifications.email !== (before?.notifyEmail ?? false)) {
        notifyEmailSince = notifications.email ? new Date() : null;
      }
    }
    const data = {
      theme: values.theme,
      defaultVehicleId: values.defaultVehicleId,
      fuelLocation: values.fuelLocation,
      ...values.regional,
      notifyEnabled: notifications.enabled,
      notifyDocuments: notifications.documents,
      notifyMaintenance: notifications.maintenance,
      notifyPayments: notifications.payments,
      notifyTrips: notifications.trips,
      notifyFuel: notifications.fuel,
      notifyMonthlySummary: notifications.monthlySummary,
      notifyEmail: notifications.email,
      notifyEmailSince,
      documentReminderDays: values.reminderTiming?.documentDays
        ? [...new Set(values.reminderTiming.documentDays)].sort((a, b) => b - a)
        : undefined,
      serviceLeadDays: values.reminderTiming?.serviceLeadDays,
      serviceLeadKm: values.reminderTiming?.serviceLeadKm,
      paymentReminderDays: values.reminderTiming?.paymentDays,
      ...(values.quietHours !== undefined && {
        quietStart: values.quietHours?.start ?? null,
        quietEnd: values.quietHours?.end ?? null,
      }),
    };
    const row = await this.prisma.userPreference.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    return toPreferences(row, await this.lastEmail(userId));
  }

  /** Everyone on a shared vehicle reads its amounts in one currency (nothing is converted). */
  private async assertCurrencyFree(userId: string, currency: string) {
    if ((await this.regional.of(userId)).currency === currency) return;
    const shared = await this.prisma.vehicleMember.count({
      where: { OR: [{ userId }, { vehicle: { userId } }] },
    });
    if (shared) {
      throw new ConflictException(
        fieldError(
          "regional.currency",
          "You share a vehicle, and everyone on it uses the same currency. Stop sharing it first.",
        ),
      );
    }
  }

  private async lastEmail(userId: string): Promise<Date | null> {
    const last = await this.prisma.emailDigest.findFirst({
      where: { userId, status: EmailDigestStatus.SENT },
      orderBy: { day: "desc" },
      select: { sentAt: true },
    });
    return last?.sentAt ?? null;
  }

  /** A new password signs every other device out (this one stays signed in) and is emailed about. */
  async changePassword(
    userId: string,
    sessionId: string,
    values: ChangePasswordValues,
  ): Promise<void> {
    const user = await this.user(userId);
    await this.checkPassword(user, values.currentPassword, "currentPassword");
    if (await this.passwords.verify(user.passwordHash, values.newPassword)) {
      throw new BadRequestException(
        fieldError("newPassword", "That's your current password. Choose a new one."),
      );
    }
    if (await this.pwned.isBreached(values.newPassword)) {
      throw new BadRequestException(fieldError("newPassword", BREACHED_PASSWORD_MESSAGE));
    }
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { passwordHash: await this.passwords.hash(values.newPassword) },
      }),
      this.prisma.session.deleteMany({ where: { userId, id: { not: sessionId } } }),
    ]);
    this.logger.log(`Password of user ${userId} changed; other sessions signed out`);
    void this.email.passwordChanged(
      user.email,
      new Date(),
      await this.regional.text(userId),
      false,
    );
  }

  async sessions(
    userId: string,
    sessionId: string,
    query: PaginationQuery,
  ): Promise<Paginated<SessionInfo>> {
    const where = { userId, expiresAt: { gt: new Date() } };
    const [rows, total] = await Promise.all([
      this.prisma.session.findMany({
        where,
        orderBy: [{ lastUsedAt: "desc" }, { id: "asc" }],
        ...pageArgs(query),
      }),
      this.prisma.session.count({ where }),
    ]);
    return new Paginated(
      rows.map((row) => ({
        id: row.id,
        device: deviceName(row.userAgent),
        createdAt: row.createdAt.toISOString(),
        lastUsedAt: row.lastUsedAt.toISOString(),
        persistent: row.persistent,
        current: row.id === sessionId,
      })),
      pageMeta(query, total),
    );
  }

  async revokeSession(userId: string, id: string): Promise<void> {
    const { count } = await this.prisma.session.deleteMany({ where: { id, userId } });
    if (!count) throw new NotFoundException("Session not found");
  }

  async revokeOtherSessions(userId: string, sessionId: string): Promise<number> {
    const { count } = await this.prisma.session.deleteMany({
      where: { userId, id: { not: sessionId } },
    });
    return count;
  }

  /**
   * Deletes the account and everything in it (the database cascades), then its files in storage.
   * Files that fail to delete are logged; the account is gone either way.
   */
  async deleteAccount(userId: string, values: DeleteAccountValues): Promise<void> {
    const user = await this.user(userId);
    await this.checkPassword(user, values.password, "password");
    const files = await this.prisma.documentFile.findMany({
      where: { userId },
      select: { key: true },
    });
    await this.prisma.$transaction(async (tx) => {
      // The next account to register this email must not inherit its open offers.
      await closeOffersTo(tx, user.email);
      await tx.user.delete({ where: { id: userId } });
    });
    await this.forget([
      ...files.map((file) => file.key),
      ...(user.avatarKey ? [user.avatarKey] : []),
    ]);
    this.logger.log(`Account ${userId} deleted`);
  }

  private async user(userId: string): Promise<User> {
    const user = await this.users.findById(userId);
    if (!user) throw new UnauthorizedException("Your session has expired. Please sign in again.");
    return user;
  }

  private async checkPassword(user: User, password: string, field: string) {
    if (!(await this.passwords.verify(user.passwordHash, password))) {
      throw new BadRequestException(fieldError(field, "That password isn't right"));
    }
  }

  private async forget(keys: string[]) {
    for (const key of keys) {
      try {
        await this.storage.delete(key);
      } catch (error) {
        this.logger.warn(`Couldn't delete stored file ${key}: ${String(error)}`);
      }
    }
  }
}

/** Open transfers and invitations to an email are closed when it leaves its account. */
async function closeOffersTo(tx: Prisma.TransactionClient, email: string) {
  await tx.vehicleInvitation.updateMany({
    where: { email: email.toLowerCase(), status: "PENDING" },
    data: { status: "REVOKED", decidedAt: new Date() },
  });
  await tx.vehicleTransfer.updateMany({
    where: { toEmail: email.toLowerCase(), status: TransferStatus.PENDING },
    data: { status: TransferStatus.CANCELLED, decidedAt: new Date() },
  });
}

function toPreferences(row: UserPreference | null, lastEmail: Date | null): UserPreferences {
  return {
    theme: row?.theme ?? ThemePreference.DARK,
    defaultVehicleId: row?.defaultVehicleId ?? null,
    fuelLocation: row?.fuelLocation ?? true,
    notifications: row
      ? {
          enabled: row.notifyEnabled,
          documents: row.notifyDocuments,
          maintenance: row.notifyMaintenance,
          payments: row.notifyPayments,
          trips: row.notifyTrips,
          fuel: row.notifyFuel,
          monthlySummary: row.notifyMonthlySummary,
          email: row.notifyEmail,
        }
      : DEFAULT_NOTIFICATIONS,
    regional: row ? toRegional(row) : DEFAULT_REGIONAL,
    quietHours:
      row?.quietStart && row.quietEnd ? { start: row.quietStart, end: row.quietEnd } : null,
    reminderTiming: row
      ? {
          documentDays: row.documentReminderDays,
          serviceLeadDays: row.serviceLeadDays,
          serviceLeadKm: row.serviceLeadKm,
          paymentDays: row.paymentReminderDays,
        }
      : DEFAULT_REMINDER_TIMING,
    calendarFeed: {
      enabled: !!row?.calendarFeedTokenHash,
      createdAt: row?.calendarFeedTokenHash
        ? (row.calendarFeedCreatedAt?.toISOString() ?? null)
        : null,
      lastAccessedAt: row?.calendarFeedTokenHash
        ? (row.calendarFeedAccessedAt?.toISOString() ?? null)
        : null,
    },
    emailLastSentAt: lastEmail?.toISOString() ?? null,
  };
}
