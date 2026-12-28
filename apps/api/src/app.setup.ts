import type { IncomingMessage } from "node:http";

import { BACKUP_MAX_BYTES, ErrorCode } from "@automate/shared";
import { HttpStatus, VersioningType } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import cookieParser from "cookie-parser";
import type { NextFunction, Request, Response } from "express";
import { performanceToolkit } from "express-performance-toolkit";
import helmet from "helmet";
import { Logger } from "nestjs-pino";
import { cleanupOpenApiDoc } from "nestjs-zod";

import {
  FLOOD_RATE_LIMIT,
  JSON_BODY_LIMIT,
  REQUEST_ID_HEADER,
} from "./common/constants/http.constants";
import { currentRequest } from "./common/current-request";
import { ERROR_RESPONSE_SCHEMA } from "./common/decorators/api-response.decorators";
import { RATE_LIMITED_MESSAGE } from "./common/filters/all-exceptions.filter";
import { proxyClientIpMiddleware } from "./common/middleware/proxy-client-ip.middleware";
import { requestIdMiddleware } from "./common/middleware/request-id.middleware";
import type { Env } from "./config/env.validation";
import { SECRET_PATH } from "./config/logger.config";
import { PrismaService } from "./database/prisma.service";

/**
 * HTTP-level setup shared by main.ts and the e2e tests, so tests exercise the real pipeline.
 * The app must be created with `{ bodyParser: false, bufferLogs: true }`.
 */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  const prefix = config.get("API_PREFIX", { infer: true });
  const version = config.get("API_VERSION", { infer: true });
  const origins = config.get("FRONTEND_URL", { infer: true });

  app.useLogger(app.get(Logger));
  app.use(requestIdMiddleware);
  app.set("trust proxy", config.get("TRUST_PROXY", { infer: true }));
  const proxySecret = config.get("PROXY_SECRET", { infer: true });
  if (proxySecret) app.use(proxyClientIpMiddleware(proxySecret));
  app.use(helmet());
  const perfUser = config.get("PERF_DASHBOARD_USER", { infer: true });
  const perfPassword = config.get("PERF_DASHBOARD_PASSWORD", { infer: true });
  if (perfUser && perfPassword) {
    setupPerformanceDashboard(app, prefix, version, { username: perfUser, password: perfPassword });
  }
  app.use(cookieParser());
  // Restoring a backup posts the whole file, so only those two routes take a larger body, and
  // only for a caller with a valid access token: body parsing runs before the guards.
  const restore = `/${prefix}/${version}/backup/restore`;
  const restorePaths = new Set([restore, `${restore}/preview`]);
  const isJson = (req: IncomingMessage) => /\bjson\b/i.test(req.headers["content-type"] ?? "");
  const isRestore = (req: IncomingMessage) => restorePaths.has((req.url ?? "").split("?")[0]!);
  const jwt = app.get(JwtService, { strict: false });
  const signedIn = (req: IncomingMessage) => {
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
    try {
      return !!token && !!jwt.verify(token);
    } catch {
      return false;
    }
  };
  // inflate: false — the web never compresses request bodies, and decompressing would let a
  // tiny request expand to the full limit, so each limit must bound the bytes on the wire.
  app.useBodyParser("json", {
    limit: JSON_BODY_LIMIT,
    inflate: false,
    type: (req: IncomingMessage) => isJson(req) && !isRestore(req),
  });
  app.useBodyParser("json", {
    limit: BACKUP_MAX_BYTES,
    inflate: false,
    type: (req: IncomingMessage) => isJson(req) && isRestore(req) && signedIn(req),
  });
  // OAuth's own format, only where an MCP app asks for or ends its tokens.
  const oauthForms = new Set(
    ["token", "revoke"].map((name) => `/${prefix}/${version}/oauth/${name}`),
  );
  app.useBodyParser("urlencoded", {
    limit: JSON_BODY_LIMIT,
    inflate: false,
    extended: false,
    type: (req: IncomingMessage) =>
      oauthForms.has((req.url ?? "").split("?")[0]!) &&
      /^application\/x-www-form-urlencoded\b/i.test(req.headers["content-type"] ?? ""),
  });
  // After the body parsers, so the context is the one the guards and services run in.
  app.use((req: Request, _res: Response, next: NextFunction) => currentRequest.run(req, next));
  app.enableCors({
    // "*" is rejected in production by env validation.
    origin: origins.includes("*") ? true : origins,
    credentials: true,
    exposedHeaders: [REQUEST_ID_HEADER],
  });
  // OAuth metadata has fixed addresses at the origin's root (modules/mcp/auth/oauth.controller.ts).
  app.setGlobalPrefix(prefix, { exclude: [".well-known/*path"] });
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: version.slice(1) });
  app.enableShutdownHooks();

  if (config.get("SWAGGER_ENABLED", { infer: true })) {
    setupSwagger(app, `${prefix}/docs`, version);
  }
}

/**
 * Every feature of the toolkit, fitted to AutoMate:
 * - per-user data is never cached: the toolkit skips bearer requests, and the auth routes carry
 *   the refresh cookie;
 * - the assistant's stream opts out of compression (no-transform);
 * - secret links (calendar feed, unsubscribe) stay off the dashboard, as they stay out of the logs.
 */
function setupPerformanceDashboard(
  app: NestExpressApplication,
  prefix: string,
  version: string,
  auth: { username: string; password: string },
): void {
  const health = `/${prefix}/${version}/health`;
  const prisma = app.get(PrismaService);
  const logger = app.get(Logger);
  const toolkit = performanceToolkit({
    dashboard: {
      path: `/${prefix}/ept`,
      auth,
      // Prometheus text at /api/ept/metrics, for a signed-in dashboard session.
      exporter: { enabled: true, requireAuth: true },
    },
    // pino already logs to the console; health checks would drown out real traffic.
    logging: { console: false, exclude: [health] },
    tracing: true,
    compression: true,
    cache: { exclude: [health, `/${prefix}/${version}/auth`] },
    rateLimit: {
      ...FLOOD_RATE_LIMIT,
      exclude: [health],
      message: {
        success: false,
        message: RATE_LIMITED_MESSAGE,
        error: { code: ErrorCode.RATE_LIMITED },
      },
    },
    queryHelper: true,
    health: {
      path: `/${prefix}/ept-health`,
      checks: { database: () => prisma.$queryRaw`SELECT 1` },
    },
    alerts: {
      rules: [
        {
          metric: "memoryUsage.heapPressure",
          threshold: 85,
          message: "Heap above 85% of its limit",
        },
        { metric: "eventLoopLag", threshold: 200, message: "Event loop lag above 200 ms" },
        {
          metric: "responseTimePercentiles.p95",
          threshold: 2000,
          message: "p95 response time above 2 s",
        },
      ],
      onAlert: (rule, value) =>
        logger.warn(`${rule.message} (now ${Math.round(value)})`, "PerformanceDashboard"),
    },
  });
  app.use((req: Request, res: Response, next: NextFunction) =>
    SECRET_PATH.test(req.url) ? next() : toolkit.middleware(req, res, next),
  );
  app.getHttpServer().on("close", () => void toolkit.close());
}

function setupSwagger(app: NestExpressApplication, path: string, version: string): void {
  const builder = new DocumentBuilder()
    .setTitle("AutoMate API")
    .setDescription(
      "REST API for AutoMate, the car ownership assistant. Every JSON response uses the " +
        "standard envelope: `{ success, message, data, meta }` or `{ success, message, error }`.",
    )
    .setVersion(version)
    .addBearerAuth();
  for (const status of [HttpStatus.TOO_MANY_REQUESTS, HttpStatus.INTERNAL_SERVER_ERROR]) {
    builder.addGlobalResponse({ status, schema: ERROR_RESPONSE_SCHEMA });
  }
  const document = SwaggerModule.createDocument(app, builder.build());
  SwaggerModule.setup(path, app, cleanupOpenApiDoc(document), { jsonDocumentUrl: `${path}/json` });
}
