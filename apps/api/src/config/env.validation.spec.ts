import { describe, expect, it } from "vitest";

import { validateEnv } from "./env.validation";

const base = {
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/automate",
  JWT_ACCESS_SECRET: "x".repeat(32),
};

describe("validateEnv", () => {
  it("applies development defaults", () => {
    const env = validateEnv(base);
    expect(env).toMatchObject({
      NODE_ENV: "development",
      PORT: 3000,
      API_PREFIX: "api",
      API_VERSION: "v1",
      FRONTEND_URL: ["http://localhost:5173"],
      LOG_LEVEL: "debug",
      SWAGGER_ENABLED: true,
      REDIS_ENABLED: false,
    });
  });

  it("disables Swagger and lowers log level in production by default", () => {
    const env = validateEnv({
      ...base,
      NODE_ENV: "production",
      FRONTEND_URL: "https://app.example.com",
    });
    expect(env.SWAGGER_ENABLED).toBe(false);
    expect(env.LOG_LEVEL).toBe("info");
  });

  it("treats blank values as unset", () => {
    expect(validateEnv({ ...base, PORT: "", REFRESH_COOKIE_SAMESITE: "" }).PORT).toBe(3000);
  });

  it("splits comma-separated origins", () => {
    const env = validateEnv({ ...base, FRONTEND_URL: "https://a.com, https://b.com" });
    expect(env.FRONTEND_URL).toEqual(["https://a.com", "https://b.com"]);
  });

  it("rejects a wildcard origin in production", () => {
    expect(() => validateEnv({ ...base, NODE_ENV: "production", FRONTEND_URL: "*" })).toThrow(
      /FRONTEND_URL/,
    );
  });

  it("turns MCP on in production only with the API's public https address", () => {
    const production = {
      ...base,
      NODE_ENV: "production",
      FRONTEND_URL: "https://app.example.in",
      MCP_ENABLED: "true",
    };
    expect(validateEnv(base).MCP_ENABLED).toBe(false);
    expect(() => validateEnv(production)).toThrow(/APP_API_URL/);
    expect(() => validateEnv({ ...production, APP_API_URL: "http://api.example.in" })).toThrow(
      /APP_API_URL/,
    );
    expect(validateEnv({ ...production, APP_API_URL: "https://api.example.in" }).MCP_ENABLED).toBe(
      true,
    );
  });

  it("requires a strong access secret without echoing it", () => {
    expect(() => validateEnv({ ...base, JWT_ACCESS_SECRET: "short-secret" })).toThrow(
      /JWT_ACCESS_SECRET/,
    );
    expect(() => validateEnv({ ...base, JWT_ACCESS_SECRET: "short-secret" })).not.toThrow(
      /short-secret/,
    );
  });

  it("requires DATABASE_URL to be a postgres URL", () => {
    expect(() => validateEnv({ ...base, DATABASE_URL: "mysql://localhost/db" })).toThrow(
      /DATABASE_URL/,
    );
  });

  it("allows local storage in production only on a declared persistent volume", () => {
    const production = { ...base, NODE_ENV: "production", STORAGE_PROVIDER: "local" };
    expect(() => validateEnv(production)).toThrow(/STORAGE_LOCAL_PERSISTENT/);
    expect(validateEnv({ ...production, STORAGE_LOCAL_PERSISTENT: "true" })).toMatchObject({
      STORAGE_PROVIDER: "local",
      STORAGE_LOCAL_PERSISTENT: true,
    });
  });

  it("requires storage credentials only when a provider is set", () => {
    expect(() => validateEnv(base)).not.toThrow();
    expect(() => validateEnv({ ...base, STORAGE_PROVIDER: "r2" })).toThrow(/STORAGE_BUCKET/);
  });

  it("writes emails to files outside production and has no email provider in production", () => {
    expect(validateEnv(base)).toMatchObject({
      EMAIL_PROVIDER: "local",
      EMAIL_FROM_NAME: "AutoMate",
      APP_WEB_URL: "http://localhost:5173",
      PASSWORD_BREACH_CHECK: true,
    });
    const production = { ...base, NODE_ENV: "production", FRONTEND_URL: "https://app.example.in" };
    expect(validateEnv(production)).toMatchObject({
      EMAIL_PROVIDER: undefined,
      APP_WEB_URL: "https://app.example.in",
    });
    expect(() => validateEnv({ ...production, EMAIL_PROVIDER: "local" })).toThrow(/EMAIL_PROVIDER/);
    expect(validateEnv({ ...base, NODE_ENV: "test" }).PASSWORD_BREACH_CHECK).toBe(false);
  });

  it("requires a key and a sender for Resend", () => {
    expect(() => validateEnv({ ...base, EMAIL_PROVIDER: "resend" })).toThrow(/RESEND_API_KEY/);
    expect(() => validateEnv({ ...base, EMAIL_PROVIDER: "resend" })).toThrow(/EMAIL_FROM_ADDRESS/);
    const env = validateEnv({
      ...base,
      EMAIL_PROVIDER: "resend",
      RESEND_API_KEY: "re_test",
      EMAIL_FROM_ADDRESS: "no-reply@mail.example.in",
    });
    expect(env.EMAIL_PROVIDER).toBe("resend");
  });

  it("takes the performance dashboard sign-in as a pair, with a long password it never echoes", () => {
    const password = "p".repeat(16);
    expect(() => validateEnv({ ...base, PERF_DASHBOARD_USER: "ops" })).toThrow(/go together/);
    expect(() => validateEnv({ ...base, PERF_DASHBOARD_PASSWORD: password })).toThrow(
      /go together/,
    );
    expect(() =>
      validateEnv({ ...base, PERF_DASHBOARD_USER: "ops", PERF_DASHBOARD_PASSWORD: "too-short" }),
    ).toThrow(/PERF_DASHBOARD_PASSWORD/);
    expect(() =>
      validateEnv({ ...base, PERF_DASHBOARD_USER: "ops", PERF_DASHBOARD_PASSWORD: "too-short" }),
    ).not.toThrow(/too-short/);
    const env = validateEnv({
      ...base,
      PERF_DASHBOARD_USER: "ops",
      PERF_DASHBOARD_PASSWORD: password,
    });
    expect(env.PERF_DASHBOARD_USER).toBe("ops");
    expect(validateEnv(base).PERF_DASHBOARD_USER).toBeUndefined();
  });
});
