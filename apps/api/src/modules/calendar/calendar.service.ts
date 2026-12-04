import type { CalendarFeedLink } from "@automate/shared";
import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import type { Env } from "@/config/env.validation";
import { PrismaService } from "@/database/prisma.service";
import { hashToken, newToken } from "@/modules/auth/tokens";
import { DocumentsService } from "@/modules/documents/documents.service";
import { RecurringExpensesService } from "@/modules/expenses/recurring-expenses.service";
import { MaintenanceService } from "@/modules/maintenance/maintenance.service";
import { RemindersService } from "@/modules/notifications/reminders.service";
import { TripPlansService } from "@/modules/trips/trip-plans.service";
import { RegionalService } from "@/regional/regional.service";

import { calendarEvents } from "./calendar-events";
import { toIcs } from "./ics";

/** newToken()'s shape (base64url); anything else is refused before it's hashed or looked up. */
const TOKEN = /^[A-Za-z0-9_-]{32,64}$/;
const HOUR_MS = 60 * 60 * 1000;
// shortcut: one page of 100 from each paged source (schedules per vehicle, payments in the next
// 90 days, trip plans); a person has far fewer. Page through them if that ever stops being true.
const PAGE = { page: 1, pageSize: 100 };

/**
 * The private calendar feed (docs/architecture/notifications.md): a secret link a calendar app
 * subscribes to. Only the token's hash is stored, so the link is shown once; a new link replaces
 * the old one at once, and turning the feed off ends it.
 */
@Injectable()
export class CalendarService {
  private readonly webUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly documents: DocumentsService,
    private readonly maintenance: MaintenanceService,
    private readonly payments: RecurringExpensesService,
    private readonly reminders: RemindersService,
    private readonly tripPlans: TripPlansService,
    private readonly regional: RegionalService,
    config: ConfigService<Env, true>,
  ) {
    this.webUrl = config.get("APP_WEB_URL", { infer: true }).replace(/\/$/, "");
  }

  /** Turns the feed on, or replaces its link (the old one stops working now). */
  async create(userId: string): Promise<CalendarFeedLink> {
    const token = newToken();
    const now = new Date();
    const feed = {
      calendarFeedTokenHash: hashToken(token),
      calendarFeedCreatedAt: now,
      calendarFeedAccessedAt: null,
    };
    await this.prisma.userPreference.upsert({
      where: { userId },
      create: { userId, ...feed },
      update: feed,
    });
    return { token, createdAt: now.toISOString() };
  }

  async disable(userId: string): Promise<void> {
    await this.prisma.userPreference.updateMany({
      where: { userId },
      data: {
        calendarFeedTokenHash: null,
        calendarFeedCreatedAt: null,
        calendarFeedAccessedAt: null,
      },
    });
  }

  /**
   * The feed for a link's token, or null when no feed has it (wrong, replaced or turned off: the
   * caller answers the same for all three). A source that fails fails the whole feed, so the
   * calendar app keeps its last copy instead of losing those events until the next refresh.
   */
  async feed(token: string, now = new Date()): Promise<string | null> {
    if (!TOKEN.test(token)) return null;
    const tokenHash = hashToken(token);
    const owner = await this.prisma.userPreference.findUnique({
      where: { calendarFeedTokenHash: tokenHash },
      select: { userId: true, calendarFeedAccessedAt: true },
    });
    if (!owner) return null;
    const { userId } = owner;

    const vehicles = await this.prisma.vehicle.findMany({
      where: { userId, archivedAt: null },
      select: { id: true, make: true, model: true },
    });
    const [documents, schedules, payments, reminders, trips, text] = await Promise.all([
      this.documents.toRemind(userId),
      Promise.all(
        vehicles.map(
          async (vehicle) => (await this.maintenance.list(userId, vehicle.id, PAGE)).items,
        ),
      ).then((lists) => lists.flat()),
      this.payments.payments(userId, { view: "upcoming", ...PAGE }).then((page) => page.items),
      this.reminders.open(userId),
      this.tripPlans.list(userId, { view: "upcoming", ...PAGE }).then((page) => page.items),
      this.regional.text(userId),
    ]);
    const ics = toIcs(
      calendarEvents(
        { documents, schedules, payments, reminders, trips },
        {
          vehicles: new Map(
            vehicles.map((vehicle) => [vehicle.id, `${vehicle.make} ${vehicle.model}`]),
          ),
          link: (path) => `${this.webUrl}${path}`,
          now,
          text,
        },
      ),
      "AutoMate",
    );

    const seen = owner.calendarFeedAccessedAt;
    if (!seen || now.getTime() - seen.getTime() >= HOUR_MS) {
      // Scoped to this token: a link replaced meanwhile isn't marked as fetched.
      await this.prisma.userPreference.updateMany({
        where: { userId, calendarFeedTokenHash: tokenHash },
        data: { calendarFeedAccessedAt: now },
      });
    }
    return ics;
  }
}
