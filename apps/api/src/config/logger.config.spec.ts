import { describe, expect, it } from "vitest";

import { loggerConfig, maskSecretPath, operationOf } from "./logger.config";

describe("maskSecretPath", () => {
  it("masks the token of a calendar feed or unsubscribe link", () => {
    expect(maskSecretPath("/api/v1/calendar/abcDEF_123-xyz.ics")).toBe(
      "/api/v1/calendar/[REDACTED]",
    );
    expect(maskSecretPath("/api/v1/email/unsubscribe/abcDEF_123?x=1")).toBe(
      "/api/v1/email/unsubscribe/[REDACTED]?x=1",
    );
  });

  it("leaves other paths alone", () => {
    expect(maskSecretPath("/api/v1/users/me/calendar-feed")).toBe("/api/v1/users/me/calendar-feed");
    expect(maskSecretPath("/api/v1/email/unsubscribe")).toBe("/api/v1/email/unsubscribe");
  });
});

describe("request logging", () => {
  it("skips the health probes and keep-awake pings only", () => {
    const { autoLogging } = loggerConfig({ NODE_ENV: "production", LOG_LEVEL: "info" })
      .pinoHttp as {
      autoLogging: { ignore: (req: { url?: string }) => boolean };
    };
    const ignored = (url: string) => autoLogging.ignore({ url });
    expect(ignored("/api/v1/health")).toBe(true);
    expect(ignored("/api/v1/health/live")).toBe(true);
    expect(ignored("/api/v1/vehicles")).toBe(false);
    expect(ignored("/api/v1/health/livestock")).toBe(false);
  });
});

describe("operationOf", () => {
  const op = "0193a4b2-7c1d-7e00-8a00-123456789abc";

  it("logs a queued write's operation id", () => {
    expect(operationOf({ headers: { "x-automate-op": op } })).toEqual({ op });
  });

  it("ignores anything that isn't one UUID", () => {
    expect(operationOf({ headers: {} })).toEqual({});
    expect(operationOf({ headers: { "x-automate-op": 'x\n{"admin":true}' } })).toEqual({});
    expect(operationOf({ headers: { "x-automate-op": [op, op] } })).toEqual({});
  });
});
