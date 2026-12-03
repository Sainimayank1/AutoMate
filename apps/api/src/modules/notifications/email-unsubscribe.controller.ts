import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Res } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ApiExcludeEndpoint, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { Response } from "express";

import { ApiErrorResponses } from "@/common/decorators/api-response.decorators";
import type { Env } from "@/config/env.validation";
import { Public } from "@/modules/auth/decorators/public.decorator";

import { EmailUnsubscribeDto } from "./dto/notifications.dto";
import { EmailDigestService } from "./email-digest.service";

/** Each link is a long random token; this only stops guessing. */
const UNSUBSCRIBE_RATE_LIMIT = { default: { limit: 10, ttl: 60_000 } };

/**
 * Stopping the daily reminder email without signing in: the token from the email is the key and
 * it can only turn that email off. Opening a link never changes anything (mail scanners open
 * links): the web page asks first and POSTs, and mail apps POST the one-click request (RFC 8058).
 */
@ApiTags("notifications")
@Controller("email/unsubscribe")
@Public()
@Throttle(UNSUBSCRIBE_RATE_LIMIT)
export class EmailUnsubscribeController {
  private readonly webUrl: string;

  constructor(
    private readonly digests: EmailDigestService,
    config: ConfigService<Env, true>,
  ) {
    this.webUrl = config.get("APP_WEB_URL", { infer: true }).replace(/\/$/, "");
  }

  @Post()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Stop the daily reminder email (the token from its unsubscribe link)" })
  @ApiErrorResponses(400, 404)
  async unsubscribe(@Body() body: EmailUnsubscribeDto): Promise<void> {
    await this.digests.unsubscribe(body.token);
  }

  /** The List-Unsubscribe URL: mail apps POST `List-Unsubscribe=One-Click`; the body isn't needed. */
  @Post(":token")
  @HttpCode(HttpStatus.OK)
  @ApiExcludeEndpoint()
  async oneClick(@Param("token") token: string): Promise<void> {
    await this.digests.unsubscribe(token);
  }

  /** The same URL opened in a browser goes to the page that asks first. */
  @Get(":token")
  @ApiExcludeEndpoint()
  open(@Param("token") token: string, @Res() res: Response): void {
    res.redirect(
      HttpStatus.SEE_OTHER,
      `${this.webUrl}/unsubscribe#token=${encodeURIComponent(token)}`,
    );
  }
}
