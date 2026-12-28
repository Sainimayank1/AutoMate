import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpStatus,
  Post,
  Res,
  UseGuards,
  VERSION_NEUTRAL,
} from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { Response } from "express";

import { Public } from "@/modules/auth/decorators/public.decorator";

import { REGISTER_RATE_LIMIT, TOKEN_RATE_LIMIT } from "../mcp.constants";
import { McpEnabledGuard } from "../mcp-enabled.guard";
import { McpOAuthService } from "./mcp-oauth.service";
import { OAuthProblem } from "./oauth-error";

/**
 * Where clients look first. At the origin's root, outside /api/v1 (app.setup.ts), as RFC 8414 and
 * RFC 9728 place them; the reverse proxy must send /.well-known/oauth-* here.
 */
@ApiExcludeController()
@Public()
@UseGuards(McpEnabledGuard)
@Controller({ path: ".well-known", version: VERSION_NEUTRAL })
export class OAuthMetadataController {
  constructor(private readonly oauth: McpOAuthService) {}

  @Get(["oauth-protected-resource", "oauth-protected-resource/*path"])
  resource(@Res() res: Response) {
    res.json(this.oauth.resourceMetadata());
  }

  @Get("oauth-authorization-server")
  server(@Res() res: Response) {
    res.json(this.oauth.serverMetadata());
  }
}

/** The OAuth endpoints apps call themselves. Answers are the protocol's, not our envelope. */
@ApiExcludeController()
@Public()
@UseGuards(McpEnabledGuard)
@Controller("oauth")
export class OAuthController {
  constructor(private readonly oauth: McpOAuthService) {}

  @Post("register")
  @Throttle(REGISTER_RATE_LIMIT)
  @Header("Cache-Control", "no-store")
  register(@Body() body: unknown, @Res() res: Response) {
    return answer(res, HttpStatus.CREATED, () => this.oauth.register(body));
  }

  @Post("token")
  @Throttle(TOKEN_RATE_LIMIT)
  @Header("Cache-Control", "no-store")
  token(
    @Body() body: unknown,
    @Headers("authorization") authorization: string | undefined,
    @Res() res: Response,
  ) {
    return answer(res, HttpStatus.OK, () => this.oauth.token(body, authorization));
  }

  @Post("revoke")
  @Throttle(TOKEN_RATE_LIMIT)
  revoke(@Body() body: unknown, @Res() res: Response) {
    return answer(res, HttpStatus.OK, async () => {
      await this.oauth.revoke(body);
      return {};
    });
  }
}

async function answer(res: Response, status: number, run: () => Promise<object>) {
  try {
    res.status(status).json(await run());
  } catch (error) {
    if (!(error instanceof OAuthProblem)) throw error;
    res.status(error.status).json({ error: error.code, error_description: error.message });
  }
}
