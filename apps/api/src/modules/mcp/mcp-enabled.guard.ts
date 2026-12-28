import { type CanActivate, Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import type { Env } from "@/config/env.validation";

/** With `MCP_ENABLED` off, the MCP and OAuth routes aren't there. */
@Injectable()
export class McpEnabledGuard implements CanActivate {
  constructor(private readonly config: ConfigService<Env, true>) {}

  canActivate(): boolean {
    if (this.config.get("MCP_ENABLED", { infer: true })) return true;
    throw new NotFoundException("The MCP server is off.");
  }
}
