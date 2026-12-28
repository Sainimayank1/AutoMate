import { toNodeHandler } from "@modelcontextprotocol/node";
import { All, Controller, Get, Req, Res, UseGuards } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ApiExcludeEndpoint, ApiOperation, ApiTags } from "@nestjs/swagger";
import { SkipThrottle, Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";

import { ApiEnvelopeResponse } from "@/common/decorators/api-response.decorators";
import type { Env } from "@/config/env.validation";
import { Public } from "@/modules/auth/decorators/public.decorator";

import { McpAuthGuard } from "./auth/mcp-auth.guard";
import { MCP_RATE_LIMIT } from "./mcp.constants";
import { McpEnabledGuard } from "./mcp-enabled.guard";
import { McpServerFactory } from "./server/mcp-server.factory";

@ApiTags("mcp")
@Controller()
export class McpController {
  private readonly handle;

  constructor(
    server: McpServerFactory,
    private readonly config: ConfigService<Env, true>,
  ) {
    this.handle = toNodeHandler(server.handler);
  }

  /**
   * MCP over Streamable HTTP. Stateless: no session to keep, so any instance can answer any request.
   * `@Public` only skips the web app's sign-in; `McpAuthGuard` asks for an MCP access token.
   */
  @All("mcp")
  @Public()
  @UseGuards(McpEnabledGuard, McpAuthGuard)
  @Throttle(MCP_RATE_LIMIT)
  @ApiExcludeEndpoint()
  async mcp(@Req() req: Request, @Res() res: Response): Promise<void> {
    await this.handle(req, res, req.body);
  }

  @Get("health/mcp")
  @Public()
  @SkipThrottle()
  @ApiOperation({ summary: "Whether the MCP server is on (its database is /health's)" })
  @ApiEnvelopeResponse({ type: "object", example: { status: "up" } })
  health() {
    return { status: this.config.get("MCP_ENABLED", { infer: true }) ? "up" : "disabled" };
  }
}
