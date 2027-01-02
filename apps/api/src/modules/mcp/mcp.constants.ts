import type { ConfigService } from "@nestjs/config";

import type { Env } from "@/config/env.validation";

export const MCP_SERVER_NAME = "automate";
/** The tool catalogue's version: raise it when a tool changes in a way clients can notice. */
export const MCP_SERVER_VERSION = "1.1.0";

export const ACCESS_TOKEN_SECONDS = 60 * 60;
const DAY_MS = 24 * 60 * 60 * 1000;
/** A connected app stays connected this long after it was last refreshed. */
export const CONNECTION_TTL_MS = 30 * DAY_MS;
export const AUTH_CODE_TTL_MS = 60 * 1000;
/** Registering is open to anyone, so an app nobody has connected in this long is forgotten. */
export const UNUSED_CLIENT_TTL_MS = 30 * DAY_MS;

export const REGISTER_RATE_LIMIT = { default: { limit: 20, ttl: 60_000 } };
export const TOKEN_RATE_LIMIT = { default: { limit: 60, ttl: 60_000 } };
/**
 * Per IP on the MCP endpoint, above the usual limit because a hosted AI client calls for many
 * people from few addresses. Each connection has its own, lower limit (`McpAuthGuard`).
 */
export const MCP_RATE_LIMIT = { default: { limit: 600, ttl: 60_000 } };
export const CONNECTION_RATE_LIMIT = { limit: 120, ttl: 60_000 };

export interface McpUrls {
  /** The API's public origin: the OAuth issuer. */
  issuer: string;
  /** The MCP endpoint: also the resource its tokens are for. */
  resource: string;
  /** RFC 9728 metadata, named in every 401. */
  resourceMetadata: string;
  /** `/api/v1`, for the OAuth endpoints. */
  api: string;
  /** The web app's consent page. */
  consent: string;
}

export function mcpUrls(config: ConfigService<Env, true>): McpUrls {
  const issuer = new URL(
    config.get("APP_API_URL", { infer: true }) ??
      `http://localhost:${config.get("PORT", { infer: true })}`,
  ).origin;
  const path = `/${config.get("API_PREFIX", { infer: true })}/${config.get("API_VERSION", { infer: true })}`;
  return {
    issuer,
    resource: `${issuer}${path}/mcp`,
    resourceMetadata: `${issuer}/.well-known/oauth-protected-resource${path}/mcp`,
    api: `${issuer}${path}`,
    consent: `${config.get("APP_WEB_URL", { infer: true }).replace(/\/$/, "")}/connect-app`,
  };
}
