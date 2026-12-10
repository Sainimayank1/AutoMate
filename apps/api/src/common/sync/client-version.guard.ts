import { CLIENT_HEADER, ErrorCode } from "@automate/shared";
import { type CanActivate, type ExecutionContext, HttpException, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Request } from "express";

import type { Env } from "@/config/env.validation";

export const CLIENT_OUTDATED_MESSAGE = "This version of AutoMate is out of date. Reload to update.";

/**
 * With `MIN_WEB_CLIENT` set, a web build older than it gets 426 before anything runs, so a device
 * that kept an old app (offline, or a tab left open) can't replay writes the API no longer reads
 * the same way. The web sends its build time in `X-AutoMate-Client`; requests without it (other
 * clients, tests, curl) are never refused.
 */
@Injectable()
export class ClientVersionGuard implements CanActivate {
  private readonly minimum: number;

  constructor(config: ConfigService<Env, true>) {
    const value = config.get("MIN_WEB_CLIENT", { infer: true });
    this.minimum = value ? Date.parse(value) : Number.NaN;
  }

  canActivate(context: ExecutionContext): boolean {
    const build = context.switchToHttp().getRequest<Request>().header(CLIENT_HEADER);
    // NaN (no minimum, or a build id that isn't a time) never compares as older.
    if (build && Date.parse(build) < this.minimum) {
      throw new HttpException(
        { code: ErrorCode.CLIENT_OUTDATED, message: CLIENT_OUTDATED_MESSAGE },
        426, // Upgrade Required (not in Nest's HttpStatus)
      );
    }
    return true;
  }
}
