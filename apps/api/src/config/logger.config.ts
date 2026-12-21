import { OPERATION_HEADER } from "@automate/shared";
import type { Params } from "nestjs-pino";

import type { Env } from "./env.validation";

/** Never logged: credentials, tokens, cookies. Request/response bodies are not logged at all. */
const REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  'res.headers["set-cookie"]',
  "*.password",
  "*.currentPassword",
  "*.newPassword",
  "*.otp",
  "*.token",
  "*.accessToken",
  "*.refreshToken",
  "*.secret",
  // Secret links: the calendar feed and email unsubscribe (and local file uploads) route a token.
  "req.params.token",
];

/** Secret links carry their token in the path, so the logged URL has it masked too. */
export const SECRET_PATH = /(\/(?:calendar|email\/unsubscribe)\/)[^/?#]+/;
export const maskSecretPath = (url: string) => url.replace(SECRET_PATH, "$1[REDACTED]");

const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

/** The offline queue's operation id (`X-AutoMate-Op`), so retries of one write can be matched up. */
export const operationOf = (req: { headers: Record<string, string | string[] | undefined> }) => {
  const op = req.headers[OPERATION_HEADER];
  return typeof op === "string" && UUID.test(op) ? { op } : {};
};

export function loggerConfig(env: Pick<Env, "NODE_ENV" | "LOG_LEVEL">): Params {
  return {
    pinoHttp: {
      level: env.LOG_LEVEL,
      transport:
        env.NODE_ENV === "development"
          ? {
              target: "pino-pretty",
              options: {
                singleLine: true,
                translateTime: "SYS:HH:MM:ss.l",
                ignore: "pid,hostname",
              },
            }
          : undefined,
      // No genReqId: pino-http reuses req.id set by requestIdMiddleware.
      customProps: operationOf,
      customLogLevel: (_req, res, err) =>
        err || res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info",
      redact: { paths: REDACT_PATHS, censor: "[REDACTED]" },
      serializers: {
        req: (req: { url?: string }) => {
          if (req.url) req.url = maskSecretPath(req.url);
          return req;
        },
      },
      // Health probes and keep-awake pings hit these often; failures are still logged by Terminus.
      autoLogging: { ignore: (req) => /\/health(\/live)?$/.test(req.url ?? "") },
    },
  };
}
