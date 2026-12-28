import { createHash, timingSafeEqual } from "node:crypto";

import {
  type ApproveAuthorizationValues,
  type AuthorizationPreview,
  type AuthorizationRequest,
  MCP_SCOPE_NAMES,
  MCP_SCOPES,
  type McpScope,
} from "@automate/shared";
import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { z } from "zod";

import type { Env } from "@/config/env.validation";
import { PrismaService } from "@/database/prisma.service";
import type { McpClient } from "@/generated/prisma/client";
import { hashToken, newToken } from "@/modules/auth/tokens";

import {
  AUTH_CODE_TTL_MS,
  CONNECTION_TTL_MS,
  type McpUrls,
  mcpUrls,
  UNUSED_CLIENT_TTL_MS,
} from "../mcp.constants";
import { knownScopes } from "./mcp-identity";
import { McpTokenService } from "./mcp-token.service";
import { OAuthProblem } from "./oauth-error";
import { isAllowedRedirect, matchesRedirect, withParams } from "./redirect-uri";

const registrationSchema = z.object({
  redirect_uris: z.array(z.string().max(2000)).min(1).max(10),
  client_name: z.string().trim().max(200).optional(),
});

const tokenSchema = z.object({
  grant_type: z.string(),
  client_id: z.uuid().optional(),
  client_secret: z.string().max(200).optional(),
  code: z.string().max(200).optional(),
  code_verifier: z
    .string()
    .regex(/^[\w.~-]{43,128}$/)
    .optional(),
  redirect_uri: z.string().max(2000).optional(),
  refresh_token: z.string().max(200).optional(),
  scope: z.string().max(2000).optional(),
  resource: z.string().max(2000).optional(),
});
type TokenRequest = z.output<typeof tokenSchema>;

const words = (scope: string | undefined) => (scope ?? "").split(" ").filter(Boolean);
const equal = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const DEAD_GRANT = "This sign-in has ended. Connect the app again.";

/**
 * The small OAuth 2.1 authorization server MCP clients need, on AutoMate's own accounts and token
 * helpers: public clients with PKCE (S256), and service credentials with client_credentials. The
 * user signs in and agrees in the web app; there is no second login. docs/mcp/authentication.md.
 */
@Injectable()
export class McpOAuthService {
  private readonly logger = new Logger(McpOAuthService.name);
  private readonly urls: McpUrls;

  constructor(
    config: ConfigService<Env, true>,
    private readonly prisma: PrismaService,
    private readonly tokens: McpTokenService,
  ) {
    this.urls = mcpUrls(config);
  }

  /** RFC 9728: which authorization server guards the MCP endpoint. */
  resourceMetadata() {
    return {
      resource: this.urls.resource,
      resource_name: "AutoMate",
      authorization_servers: [this.urls.issuer],
      scopes_supported: MCP_SCOPE_NAMES,
      bearer_methods_supported: ["header"],
    };
  }

  /** RFC 8414. */
  serverMetadata() {
    return {
      issuer: this.urls.issuer,
      authorization_endpoint: this.urls.consent,
      token_endpoint: `${this.urls.api}/oauth/token`,
      registration_endpoint: `${this.urls.api}/oauth/register`,
      revocation_endpoint: `${this.urls.api}/oauth/revoke`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token", "client_credentials"],
      token_endpoint_auth_methods_supported: ["none", "client_secret_basic", "client_secret_post"],
      revocation_endpoint_auth_methods_supported: ["none"],
      code_challenge_methods_supported: ["S256"],
      scopes_supported: MCP_SCOPE_NAMES,
      authorization_response_iss_parameter_supported: true,
    };
  }

  /** RFC 7591. Open, as MCP clients expect; an app gets nothing until a user agrees. */
  async register(body: unknown) {
    const parsed = registrationSchema.safeParse(body);
    if (!parsed.success) {
      throw new OAuthProblem("invalid_client_metadata", "Send redirect_uris, and a client_name");
    }
    const { redirect_uris: redirectUris, client_name: name } = parsed.data;
    if (!redirectUris.every(isAllowedRedirect)) {
      throw new OAuthProblem("invalid_redirect_uri", "Use https, or http on localhost");
    }
    await this.prisma.mcpClient.deleteMany({
      where: {
        lastUsedAt: { lt: new Date(Date.now() - UNUSED_CLIENT_TTL_MS) },
        connections: { none: {} },
      },
    });
    const client = await this.prisma.mcpClient.create({
      data: { name: printable(name) || new URL(redirectUris[0]!).host || "App", redirectUris },
    });
    return {
      client_id: client.id,
      client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
      client_name: client.name,
      redirect_uris: client.redirectUris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    };
  }

  /** What the consent page shows, after checking that the request is one we'd answer. */
  async preview(request: AuthorizationRequest): Promise<AuthorizationPreview> {
    const client = await this.checked(request);
    const target = new URL(request.redirect_uri);
    return {
      appName: client.name,
      redirectHost: target.host || target.protocol.replace(":", ""),
      scopes: offered(request),
      cancelUrl: this.answer(request, { error: "access_denied" }),
    };
  }

  /** The signed-in user agreed: where to send the browser, with a one-time code. */
  async approve(
    userId: string,
    { request, scopes }: ApproveAuthorizationValues,
  ): Promise<{ redirectUrl: string }> {
    const client = await this.checked(request);
    const offer = offered(request);
    if (scopes.some((scope) => !offer.includes(scope))) {
      throw new BadRequestException("The app didn't ask for one of these permissions.");
    }
    const code = newToken();
    const now = Date.now();
    await this.prisma.$transaction([
      // Kept a day past their minute, so a code coming back is still recognised.
      this.prisma.mcpAuthCode.deleteMany({
        where: { expiresAt: { lt: new Date(now - 24 * 60 * 60 * 1000) } },
      }),
      this.prisma.mcpClient.update({ where: { id: client.id }, data: { lastUsedAt: new Date() } }),
      this.prisma.mcpAuthCode.create({
        data: {
          codeHash: hashToken(code),
          clientId: client.id,
          userId,
          redirectUri: request.redirect_uri,
          codeChallenge: request.code_challenge,
          scopes,
          expiresAt: new Date(now + AUTH_CODE_TTL_MS),
        },
      }),
    ]);
    return { redirectUrl: this.answer(request, { code }) };
  }

  /** `POST /oauth/token`. */
  async token(body: unknown, authorization: string | undefined) {
    const parsed = tokenSchema.safeParse(body);
    if (!parsed.success) throw new OAuthProblem("invalid_request", "A field is missing or wrong");
    const input = { ...parsed.data, ...basicCredentials(authorization) };
    if (input.resource !== undefined) this.checkResource(input.resource);
    switch (input.grant_type) {
      case "authorization_code":
        return this.exchange(input);
      case "refresh_token":
        return this.refresh(input);
      case "client_credentials":
        return this.clientCredentials(input);
      default:
        throw new OAuthProblem("unsupported_grant_type", "Use authorization_code");
    }
  }

  /** RFC 7009: ends the connection. An unknown token is answered the same. */
  async revoke(body: unknown): Promise<void> {
    const token = z.object({ token: z.string().max(5000) }).safeParse(body).data?.token;
    if (!token) return;
    const connectionId = this.tokens.connectionOf(token);
    await this.prisma.mcpConnection.deleteMany({
      where: connectionId ? { id: connectionId } : { refreshTokenHash: hashToken(token) },
    });
  }

  private async exchange({ code, code_verifier, client_id, redirect_uri }: TokenRequest) {
    if (!code || !code_verifier || !client_id || !redirect_uri) {
      throw new OAuthProblem(
        "invalid_request",
        "Send code, code_verifier, client_id and redirect_uri",
      );
    }
    const codeHash = hashToken(code);
    const row = await this.prisma.mcpAuthCode.findUnique({
      where: { codeHash },
      include: { client: true },
    });
    const challenge = createHash("sha256").update(code_verifier).digest("base64url");
    if (
      !row ||
      row.clientId !== client_id ||
      row.redirectUri !== redirect_uri ||
      !equal(row.codeChallenge, challenge)
    ) {
      throw new OAuthProblem("invalid_grant", "This code isn't valid");
    }
    if (row.usedAt) {
      // Someone else holds a copy of the code: what it gave out ends.
      if (row.connectionId) {
        await this.prisma.mcpConnection.deleteMany({ where: { id: row.connectionId } });
      }
      this.logger.warn({ clientId: row.clientId, userId: row.userId }, "MCP code used twice");
      throw new OAuthProblem("invalid_grant", "This code was already used");
    }
    if (row.expiresAt <= new Date()) throw new OAuthProblem("invalid_grant", "This code expired");

    const refreshToken = newToken();
    const connection = await this.prisma.$transaction(async (tx) => {
      // Of two exchanges at once, one wins.
      const { count } = await tx.mcpAuthCode.updateMany({
        where: { codeHash, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (!count) throw new OAuthProblem("invalid_grant", "This code was already used");
      // Connecting the same app again replaces what it had.
      await tx.mcpConnection.deleteMany({ where: { userId: row.userId, clientId: row.clientId } });
      const created = await tx.mcpConnection.create({
        data: {
          userId: row.userId,
          clientId: row.clientId,
          name: row.client.name,
          scopes: row.scopes,
          refreshTokenHash: hashToken(refreshToken),
          expiresAt: new Date(Date.now() + CONNECTION_TTL_MS),
        },
      });
      await tx.mcpAuthCode.update({ where: { codeHash }, data: { connectionId: created.id } });
      return created;
    });
    this.logger.log({ connectionId: connection.id, userId: row.userId }, "MCP app connected");
    return { ...this.tokens.issue(connection, connection.scopes), refresh_token: refreshToken };
  }

  /** Rotates: the presented token stops working. An already rotated one ends the connection. */
  private async refresh({ refresh_token: token, client_id, scope }: TokenRequest) {
    if (!token || !client_id) {
      throw new OAuthProblem("invalid_request", "Send refresh_token and client_id");
    }
    const hash = hashToken(token);
    const connection = await this.prisma.mcpConnection.findUnique({
      where: { refreshTokenHash: hash },
    });
    if (!connection) {
      const { count } = await this.prisma.mcpConnection.deleteMany({
        where: { previousTokenHash: hash },
      });
      if (count) this.logger.warn("MCP refresh token reused; connection ended");
      throw new OAuthProblem("invalid_grant", DEAD_GRANT);
    }
    if (connection.clientId !== client_id || connection.expiresAt <= new Date()) {
      throw new OAuthProblem("invalid_grant", DEAD_GRANT);
    }
    const scopes = narrowed(connection.scopes, scope);
    const refreshToken = newToken();
    const { count } = await this.prisma.mcpConnection.updateMany({
      where: { id: connection.id, refreshTokenHash: hash },
      data: {
        refreshTokenHash: hashToken(refreshToken),
        previousTokenHash: hash,
        expiresAt: new Date(Date.now() + CONNECTION_TTL_MS),
      },
    });
    if (!count) throw new OAuthProblem("invalid_grant", DEAD_GRANT);
    return { ...this.tokens.issue(connection, scopes), refresh_token: refreshToken };
  }

  private async clientCredentials({ client_id, client_secret, scope }: TokenRequest) {
    const connection =
      client_id && client_secret
        ? await this.prisma.mcpConnection.findUnique({ where: { id: client_id } })
        : null;
    if (
      !connection?.secretHash ||
      !equal(connection.secretHash, hashToken(client_secret!)) ||
      connection.expiresAt <= new Date()
    ) {
      throw new OAuthProblem("invalid_client", "This credential isn't valid");
    }
    return this.tokens.issue(connection, narrowed(connection.scopes, scope));
  }

  private async checked(request: AuthorizationRequest): Promise<McpClient> {
    const client = await this.prisma.mcpClient.findUnique({ where: { id: request.client_id } });
    // Never sent back to an address the app didn't register.
    if (!client?.redirectUris.some((uri) => matchesRedirect(uri, request.redirect_uri))) {
      throw new BadRequestException("This app isn't registered. Start again from the app.");
    }
    if (request.resource !== undefined && !this.isOurs(request.resource)) {
      throw new BadRequestException("This request is for another server.");
    }
    return client;
  }

  private answer(request: AuthorizationRequest, params: Record<string, string>): string {
    return withParams(request.redirect_uri, {
      ...params,
      state: request.state,
      iss: this.urls.issuer,
    });
  }

  private checkResource(resource: string) {
    if (!this.isOurs(resource)) {
      throw new OAuthProblem("invalid_target", "This request is for another server");
    }
  }

  private isOurs(resource: string): boolean {
    return resource.replace(/\/$/, "") === this.urls.resource;
  }
}

/** What the app asked for; one that names nothing is offered only what reads. */
function offered(request: AuthorizationRequest): McpScope[] {
  const asked = knownScopes(words(request.scope));
  return asked.length ? asked : MCP_SCOPE_NAMES.filter((scope) => !MCP_SCOPES[scope].write);
}

/**
 * What's both asked for and granted. SDK clients ask for all the server has, so more than was
 * granted isn't an error; the answer's `scope` says what was given (RFC 6749 §3.3).
 */
function narrowed(granted: string[], scope: string | undefined): string[] {
  const asked = words(scope);
  if (!asked.length) return granted;
  const given = granted.filter((name) => asked.includes(name));
  if (!given.length) throw new OAuthProblem("invalid_scope", "None of this was agreed to");
  return given;
}

/** `client_secret_basic`: both halves form-encoded (RFC 6749 §2.3.1). */
function basicCredentials(header: string | undefined) {
  const encoded = /^Basic (.+)$/i.exec(header ?? "")?.[1];
  if (!encoded) return {};
  const [id = "", ...secret] = Buffer.from(encoded, "base64").toString().split(":");
  try {
    return {
      client_id: z.uuid().parse(decodeURIComponent(id)),
      client_secret: decodeURIComponent(secret.join(":")),
    };
  } catch {
    throw new OAuthProblem("invalid_client", "This credential isn't valid");
  }
}

/** An app's own name, shown to people: one line, no control or direction-changing characters. */
const printable = (name = "") =>
  name
    .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "")
    .trim()
    .slice(0, 60);
