import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";

import type { Env } from "@/config/env.validation";
import { PrismaService } from "@/database/prisma.service";
import type { McpConnection } from "@/generated/prisma/client";

import { ACCESS_TOKEN_SECONDS, mcpUrls } from "../mcp.constants";
import { knownScopes, type McpIdentity } from "./mcp-identity";

interface McpTokenPayload {
  sub: string;
  /** The connection (`mcp_connections.id`): the token works only while it exists. */
  cid: string;
  scope: string;
}

/** `lastUsedAt` is for people to read, so it's written at most this often. */
const LAST_USED_EVERY_MS = 60_000;

/**
 * Access tokens for the MCP endpoint. Signed like the web app's, but for another audience: neither
 * is accepted in the other's place.
 */
@Injectable()
export class McpTokenService {
  private readonly audience: string;

  constructor(
    config: ConfigService<Env, true>,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {
    this.audience = mcpUrls(config).resource;
  }

  issue(connection: Pick<McpConnection, "id" | "userId">, scopes: readonly string[]) {
    const scope = scopes.join(" ");
    const payload: McpTokenPayload = { sub: connection.userId, cid: connection.id, scope };
    return {
      access_token: this.jwt.sign(payload, {
        audience: this.audience,
        expiresIn: ACCESS_TOKEN_SECONDS,
      }),
      token_type: "Bearer",
      expires_in: ACCESS_TOKEN_SECONDS,
      scope,
    };
  }

  /** Null for anything but a live token of a live connection. */
  async verify(token: string): Promise<McpIdentity | null> {
    const payload = this.read(token);
    if (!payload) return null;
    const connection = await this.prisma.mcpConnection.findUnique({ where: { id: payload.cid } });
    const now = new Date();
    if (!connection || connection.userId !== payload.sub || connection.expiresAt <= now) {
      return null;
    }
    if (now.getTime() - (connection.lastUsedAt?.getTime() ?? 0) > LAST_USED_EVERY_MS) {
      // updateMany: revoked meanwhile is not an error.
      await this.prisma.mcpConnection.updateMany({
        where: { id: connection.id },
        data: { lastUsedAt: now },
      });
    }
    const granted = payload.scope.split(" ").filter((scope) => connection.scopes.includes(scope));
    return {
      userId: connection.userId,
      connectionId: connection.id,
      clientName: connection.name,
      scopes: knownScopes(granted),
    };
  }

  /** The connection an access token names, without asking whether it still exists. */
  connectionOf(token: string): string | null {
    return this.read(token)?.cid ?? null;
  }

  private read(token: string): McpTokenPayload | null {
    try {
      const payload = this.jwt.verify<McpTokenPayload>(token, { audience: this.audience });
      return payload.cid && payload.sub ? payload : null;
    } catch {
      return null;
    }
  }
}
