import {
  type ConnectedApp,
  type ConnectedAppsConfig,
  type CreateServiceCredentialValues,
  pageMeta,
  type PaginationQuery,
  type ServiceCredential,
} from "@automate/shared";
import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import { pageArgs, Paginated } from "@/common/pagination/paginated";
import type { Env } from "@/config/env.validation";
import { PrismaService } from "@/database/prisma.service";
import type { McpConnection } from "@/generated/prisma/client";
import { hashToken, newToken } from "@/modules/auth/tokens";

import { knownScopes } from "./auth/mcp-identity";
import { mcpUrls } from "./mcp.constants";

const DAY_MS = 24 * 60 * 60 * 1000;

const toConnectedApp = (row: McpConnection): ConnectedApp => ({
  id: row.id,
  name: row.name,
  kind: row.secretHash ? "SERVICE" : "APP",
  scopes: knownScopes(row.scopes),
  createdAt: row.createdAt.toISOString(),
  lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  expiresAt: row.expiresAt.toISOString(),
});

/** The apps and service credentials a user has let into their account. */
@Injectable()
export class ConnectedAppsService {
  private readonly logger = new Logger(ConnectedAppsService.name);

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly prisma: PrismaService,
  ) {}

  settings(): ConnectedAppsConfig {
    return {
      enabled: this.config.get("MCP_ENABLED", { infer: true }),
      serverUrl: mcpUrls(this.config).resource,
    };
  }

  /** Expired ones are left out: they can't do anything. */
  async list(userId: string, query: PaginationQuery): Promise<Paginated<ConnectedApp>> {
    const where = { userId, expiresAt: { gt: new Date() } };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.mcpConnection.count({ where }),
      this.prisma.mcpConnection.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        ...pageArgs(query),
      }),
    ]);
    return new Paginated(rows.map(toConnectedApp), pageMeta(query, total));
  }

  async createCredential(
    userId: string,
    { name, scopes, expiresInDays }: CreateServiceCredentialValues,
  ): Promise<ServiceCredential> {
    const clientSecret = newToken();
    const row = await this.prisma.mcpConnection.create({
      data: {
        userId,
        name,
        scopes,
        secretHash: hashToken(clientSecret),
        expiresAt: new Date(Date.now() + expiresInDays * DAY_MS),
      },
    });
    this.logger.log({ connectionId: row.id, userId }, "MCP service credential created");
    return { ...toConnectedApp(row), clientSecret };
  }

  /** Its access and refresh tokens stop working at once. */
  async disconnect(userId: string, id: string): Promise<void> {
    const { count } = await this.prisma.mcpConnection.deleteMany({ where: { id, userId } });
    if (!count) throw new NotFoundException("Connected app not found");
    this.logger.log({ connectionId: id, userId }, "MCP connection removed by its user");
  }
}
