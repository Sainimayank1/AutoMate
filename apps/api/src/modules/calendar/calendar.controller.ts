import type { CalendarFeedLink } from "@automate/shared";
import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  StreamableFile,
} from "@nestjs/common";
import { ApiBearerAuth, ApiExcludeEndpoint, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";

import {
  ApiEnvelopeResponse,
  ApiErrorResponses,
} from "@/common/decorators/api-response.decorators";
import type { AuthUser } from "@/modules/auth/auth.types";
import { CurrentUser } from "@/modules/auth/decorators/current-user.decorator";
import { Public } from "@/modules/auth/decorators/public.decorator";

import { CalendarService } from "./calendar.service";

/** Calendar apps fetch a feed every few hours; this only stops guessing and floods. */
const FEED_RATE_LIMIT = { default: { limit: 30, ttl: 60_000 } };

const FEED_LINK_SCHEMA = {
  type: "object" as const,
  properties: {
    token: { type: "string" as const, description: "Shown once: the server keeps only a hash" },
    createdAt: { type: "string" as const, format: "date-time" },
  },
};

/** The private calendar feed: turn it on or get a new link, turn it off, and the feed itself. */
@ApiTags("calendar")
@Controller()
export class CalendarController {
  constructor(private readonly calendar: CalendarService) {}

  @Post("users/me/calendar-feed")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Turn the calendar feed on, or replace its link (the old one stops)" })
  @ApiEnvelopeResponse(FEED_LINK_SCHEMA)
  @ApiErrorResponses(401)
  create(@CurrentUser() user: AuthUser): Promise<CalendarFeedLink> {
    return this.calendar.create(user.id);
  }

  @Delete("users/me/calendar-feed")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Turn the calendar feed off (its link stops working)" })
  @ApiErrorResponses(401)
  async disable(@CurrentUser() user: AuthUser): Promise<void> {
    await this.calendar.disable(user.id);
  }

  /**
   * Fetched by calendar apps without a session: the token in the path is the only key. A wrong,
   * replaced or switched-off link all get the same 404. The token is masked in the request log.
   */
  @Get("calendar/:token")
  @Public()
  @Throttle(FEED_RATE_LIMIT)
  @Header("Cache-Control", "private, no-store")
  @Header("X-Robots-Tag", "noindex")
  @ApiExcludeEndpoint()
  async feed(@Param("token") file: string): Promise<StreamableFile> {
    const ics = file.endsWith(".ics") ? await this.calendar.feed(file.slice(0, -4)) : null;
    if (ics === null) throw new NotFoundException();
    return new StreamableFile(Buffer.from(ics, "utf8"), {
      type: "text/calendar; charset=utf-8",
      disposition: 'inline; filename="automate.ics"',
    });
  }
}
