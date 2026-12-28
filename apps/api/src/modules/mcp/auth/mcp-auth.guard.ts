import type { McpScope } from "@automate/shared";
import type { AuthInfo } from "@modelcontextprotocol/server";
import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectThrottlerStorage, type ThrottlerStorage } from "@nestjs/throttler";
import type { Request, Response } from "express";

import type { Env } from "@/config/env.validation";

import { CONNECTION_RATE_LIMIT, mcpUrls } from "../mcp.constants";
import { McpToolRegistry } from "../server/mcp-tool.registry";
import { toAuthInfo } from "./mcp-identity";
import { McpTokenService } from "./mcp-token.service";

const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

/**
 * The MCP endpoint's door: the right host, a live access token made for it, the connection's own
 * rate limit, and the scope the called tool needs. A 401 or 403 names the metadata a client needs to
 * sign in or ask for more (MCP authorization specification).
 */
@Injectable()
export class McpAuthGuard implements CanActivate {
  private readonly logger = new Logger(McpAuthGuard.name);
  private readonly hosts: string[];
  private readonly origins: string[];
  private readonly metadataUrl: string;

  constructor(
    config: ConfigService<Env, true>,
    private readonly tokens: McpTokenService,
    private readonly registry: McpToolRegistry,
    @InjectThrottlerStorage() private readonly throttler: ThrottlerStorage,
  ) {
    const urls = mcpUrls(config);
    const production = config.get("NODE_ENV", { infer: true }) === "production";
    this.hosts = [new URL(urls.issuer).hostname, ...(production ? [] : LOOPBACK)];
    this.origins = [new URL(urls.issuer).origin, ...config.get("FRONTEND_URL", { infer: true })];
    this.metadataUrl = urls.resourceMetadata;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request & { auth?: AuthInfo }>();
    const response = http.getResponse<Response>();

    // DNS rebinding: a page whose name was pointed at this server still sends its own name.
    if (!this.hosts.includes(request.hostname)) {
      throw new ForbiddenException("This address isn't the MCP server's.");
    }
    // Apps send no Origin; a browser always does, and only our own pages may call from one.
    const { origin } = request.headers;
    if (origin && !this.origins.includes(origin)) {
      throw new ForbiddenException("This page can't use the MCP server.");
    }
    const token = /^Bearer ([^\s]+)$/i.exec(request.headers.authorization ?? "")?.[1];
    const identity = token ? await this.tokens.verify(token) : null;
    if (!token || !identity) {
      if (token) this.logger.warn("MCP request with an invalid token");
      this.challenge(response, token ? { error: "invalid_token" } : {});
      throw new UnauthorizedException("Connect to AutoMate again.");
    }
    const { connectionId, userId } = identity;
    const { ttl, limit } = CONNECTION_RATE_LIMIT;
    const hit = await this.throttler.increment(`mcp:${connectionId}`, ttl, limit, ttl, "mcp");
    if (hit.isBlocked) {
      this.logger.warn({ connectionId, userId }, "MCP rate limit reached");
      response.setHeader("Retry-After", hit.timeToBlockExpire);
      throw new HttpException("Too many requests", HttpStatus.TOO_MANY_REQUESTS);
    }
    const missing = this.missingScope(request.body, identity.scopes);
    if (missing) {
      this.logger.warn({ connectionId, userId, scope: missing }, "MCP call without its scope");
      this.challenge(response, {
        error: "insufficient_scope",
        scope: [...identity.scopes, missing].join(" "),
      });
      throw new ForbiddenException(`This connection wasn't given ${missing}.`);
    }
    request.auth = toAuthInfo(identity, token);
    return true;
  }

  private missingScope(body: unknown, scopes: McpScope[]): McpScope | undefined {
    const { method, params } = (body ?? {}) as { method?: unknown; params?: { name?: unknown } };
    if (method !== "tools/call") return undefined;
    const scope = this.registry.find(params?.name)?.scope;
    return scope && !scopes.includes(scope) ? scope : undefined;
  }

  private challenge(response: Response, params: Record<string, string>) {
    const all = Object.entries({ ...params, resource_metadata: this.metadataUrl });
    response.setHeader(
      "WWW-Authenticate",
      `Bearer ${all.map(([key, value]) => `${key}="${value}"`).join(", ")}`,
    );
  }
}
