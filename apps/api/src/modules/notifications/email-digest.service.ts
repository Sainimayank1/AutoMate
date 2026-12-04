import {
  EMAIL_DIGEST_TIME,
  NotificationCategory,
  NotificationPriority,
  wallClock,
} from "@automate/shared";
import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import type { Env } from "@/config/env.validation";
import { PrismaService } from "@/database/prisma.service";
import { EmailService } from "@/email/email.service";
import type { DigestItem } from "@/email/templates/templates";
import { EmailDigestStatus } from "@/generated/prisma/client";
import { hashToken, newToken } from "@/modules/auth/tokens";

import { NotificationsService } from "./notifications.service";

/** Items listed in one email; the rest are counted ("And 4 more"). */
export const DIGEST_LIMIT = 50;
/** Users read per query while going through everyone with the email on. */
const BATCH = 100;
/** newToken()'s shape (base64url). */
const TOKEN = /^[A-Za-z0-9_-]{32,64}$/;
const CATEGORY: Record<NotificationCategory, string> = {
  [NotificationCategory.DOCUMENTS]: "Documents",
  [NotificationCategory.MAINTENANCE]: "Maintenance",
  [NotificationCategory.EXPENSES]: "Payments",
  [NotificationCategory.FUEL]: "Fuel",
  [NotificationCategory.TRIPS]: "Trips",
  [NotificationCategory.REMINDERS]: "Reminders",
};

/**
 * The account's day when its email is due: from EMAIL_DIGEST_TIME on its own clock until
 * midnight (a missed or late hourly run is made up later), else null.
 */
export function digestDay(now: Date, timeZone: string): string | null {
  const clock = wallClock(now, timeZone);
  return clock.time >= EMAIL_DIGEST_TIME ? clock.date : null;
}

/** A calendar day as a DATE column value. */
const dbDay = (day: string) => new Date(`${day}T00:00:00.000Z`);

/**
 * The daily reminder email (docs/architecture/notifications.md). The inbox is the only source:
 * what's new since the user turned the email on, HIGH and MEDIUM like push, not emailed, read,
 * dismissed or snoozed. Pushed or not doesn't matter: the email is the day's summary.
 *
 * At most one email per user per day of their own, however many runs or instances overlap: the unique
 * (user, day) row is claimed before sending. A failed or interrupted send isn't retried that day
 * (no second email); its items aren't marked emailed, so tomorrow's email carries them.
 */
@Injectable()
export class EmailDigestService {
  private readonly logger = new Logger(EmailDigestService.name);
  private readonly webUrl: string;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly notifications: NotificationsService,
    config: ConfigService<Env, true>,
  ) {
    this.webUrl = config.get("APP_WEB_URL", { infer: true }).replace(/\/$/, "");
  }

  /** Called by the hourly job; each account's email waits for EMAIL_DIGEST_TIME in its zone. */
  async dispatch(now = new Date()): Promise<{ users: number; sent: number }> {
    if (!this.email.available || this.running) return { users: 0, sent: 0 };
    this.running = true;
    try {
      return await this.dispatchAll(now);
    } finally {
      this.running = false;
    }
  }

  /** The unsubscribe link's token turns the email off; nothing else. The same answer twice. */
  async unsubscribe(token: string): Promise<void> {
    const digest = TOKEN.test(token)
      ? await this.prisma.emailDigest.findUnique({
          where: { unsubscribeTokenHash: hashToken(token) },
          select: { userId: true },
        })
      : null;
    if (!digest) throw new NotFoundException("This unsubscribe link isn't valid.");
    await this.prisma.userPreference.updateMany({
      where: { userId: digest.userId },
      data: { notifyEmail: false, notifyEmailSince: null },
    });
  }

  private async dispatchAll(now: Date): Promise<{ users: number; sent: number }> {
    let users = 0;
    let sent = 0;
    let cursor: string | undefined;
    for (;;) {
      const batch = await this.prisma.userPreference.findMany({
        where: {
          notifyEnabled: true,
          notifyEmail: true,
          notifyEmailSince: { not: null },
          user: { emailVerifiedAt: { not: null } },
        },
        select: { userId: true, timeZone: true },
        orderBy: { userId: "asc" },
        take: BATCH,
        ...(cursor && { cursor: { userId: cursor }, skip: 1 }),
      });
      // shortcut: users one after another (each syncs its inbox); fine for hundreds, move to a
      // queue with workers when an hourly run stops finishing well within the hour.
      for (const { userId, timeZone } of batch) {
        const day = digestDay(now, timeZone);
        if (!day || (await this.sentOn(userId, day))) continue;
        users += 1;
        try {
          if (await this.sendTo(userId, day, timeZone)) sent += 1;
        } catch (error) {
          this.logger.warn({ err: error, userId }, "Reminder email failed for a user");
        }
      }
      if (batch.length < BATCH) break;
      cursor = batch.at(-1)!.userId;
    }
    if (users) this.logger.log({ users, sent }, "Reminder emails dispatched");
    return { users, sent };
  }

  /** The day's email is claimed already (sent, or tried and failed). */
  private async sentOn(userId: string, day: string): Promise<boolean> {
    const claimed = await this.prisma.emailDigest.findUnique({
      where: { userId_day: { userId, day: dbDay(day) } },
      select: { userId: true },
    });
    return claimed !== null;
  }

  private async sendTo(userId: string, day: string, timeZone: string): Promise<boolean> {
    await this.notifications.sync(userId, { force: true });
    // Read after the sync: turned off meanwhile means no email, and its start time is current.
    const prefs = await this.prisma.userPreference.findUnique({
      where: { userId },
      select: {
        notifyEmail: true,
        notifyEmailSince: true,
        user: { select: { email: true } },
      },
    });
    if (!prefs?.notifyEmail || !prefs.notifyEmailSince) return false;
    const where = {
      userId,
      emailedAt: null,
      readAt: null,
      dismissedAt: null,
      priority: { in: [NotificationPriority.HIGH, NotificationPriority.MEDIUM] },
      // A snooze moves activeAt to when it comes back, so snoozed ones wait until then.
      activeAt: { gte: prefs.notifyEmailSince, lte: new Date() },
    };
    const [rows, total] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: [{ priority: "asc" }, { activeAt: "desc" }],
        take: DIGEST_LIMIT,
        include: { vehicle: { select: { make: true, model: true } } },
      }),
      this.prisma.notification.count({ where }),
    ]);
    if (!rows.length) return false;

    const token = newToken();
    const claim = await this.prisma.emailDigest.createMany({
      data: [{ userId, day: dbDay(day), unsubscribeTokenHash: hashToken(token), count: total }],
      skipDuplicates: true,
    });
    if (!claim.count) return false; // another run has today's email
    const key = { userId_day: { userId, day: dbDay(day) } };

    const items: DigestItem[] = rows.map((row) => ({
      title: row.title,
      vehicle: row.vehicle ? `${row.vehicle.make} ${row.vehicle.model}` : null,
      urgent: row.priority === NotificationPriority.HIGH,
      category: CATEGORY[row.category],
      url: `${this.webUrl}${row.href ?? "/notifications"}`,
    }));
    const delivered = await this.email.reminderDigest(
      prefs.user.email,
      { items, more: total - rows.length, timeZone },
      token,
    );
    if (!delivered) {
      await this.prisma.emailDigest.update({
        where: key,
        data: { status: EmailDigestStatus.FAILED },
      });
      return false;
    }
    const sentAt = new Date();
    await this.prisma.$transaction([
      this.prisma.emailDigest.update({
        where: key,
        data: { status: EmailDigestStatus.SENT, sentAt },
      }),
      // Only what was listed: the "more" ones go in tomorrow's email.
      this.prisma.notification.updateMany({
        where: { id: { in: rows.map((row) => row.id) } },
        data: { emailedAt: sentAt },
      }),
    ]);
    return true;
  }
}
