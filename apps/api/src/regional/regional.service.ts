import { DEFAULT_REGIONAL, type RegionalPreferences, todayIn } from "@automate/shared";
import { Injectable } from "@nestjs/common";

import { type TextFormat, textFormat } from "@/common/format";
import { PrismaService } from "@/database/prisma.service";
import type { UserPreference } from "@/generated/prisma/client";

const REGIONAL_COLUMNS = {
  userId: true,
  locale: true,
  currency: true,
  distanceUnit: true,
  volumeUnit: true,
  efficiencyUnit: true,
  dateFormat: true,
  timeZone: true,
} as const;

type RegionalRow = Pick<UserPreference, keyof typeof REGIONAL_COLUMNS>;

/** A preferences row's regional columns (the API validated them when saved). */
export const toRegional = (row: Omit<RegionalRow, "userId">): RegionalPreferences => ({
  locale: row.locale as RegionalPreferences["locale"],
  currency: row.currency as RegionalPreferences["currency"],
  distanceUnit: row.distanceUnit,
  volumeUnit: row.volumeUnit,
  efficiencyUnit: row.efficiencyUnit,
  dateFormat: row.dateFormat,
  timeZone: row.timeZone,
});

/**
 * Each account's regional preferences for what the API works out and writes: its "today" (time
 * zone), its money and units in text. India until the account changes them.
 */
@Injectable()
export class RegionalService {
  constructor(private readonly prisma: PrismaService) {}

  async of(userId: string): Promise<RegionalPreferences> {
    const row = await this.prisma.userPreference.findUnique({
      where: { userId },
      select: REGIONAL_COLUMNS,
    });
    return row ? toRegional(row) : DEFAULT_REGIONAL;
  }

  /** Several accounts' at once, for jobs that run across users. */
  async ofMany(userIds: string[]): Promise<Map<string, RegionalPreferences>> {
    const rows = await this.prisma.userPreference.findMany({
      where: { userId: { in: userIds } },
      select: REGIONAL_COLUMNS,
    });
    const found = new Map(rows.map((row) => [row.userId, toRegional(row)]));
    return new Map(userIds.map((id) => [id, found.get(id) ?? DEFAULT_REGIONAL]));
  }

  /** Text in the account's formats. */
  async text(userId: string): Promise<TextFormat> {
    return textFormat(await this.of(userId));
  }

  /** Today's date in the account's time zone, "YYYY-MM-DD". */
  async today(userId: string, now: Date = new Date()): Promise<string> {
    return todayIn((await this.of(userId)).timeZone, now);
  }
}
