/**
 * The performance dashboard (express-performance-toolkit), switched on by its two env vars and
 * booted through the same configureApp() as main.ts. Needs PostgreSQL, like the other e2e tests.
 */
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import type { Metrics } from "express-performance-toolkit";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { AppModule } from "@/app.module";
import { configureApp } from "@/app.setup";

// Set before AppModule is imported: ConfigModule validates the environment at import time.
const auth = vi.hoisted(() => {
  const credentials = { username: "ops", password: "perf-dashboard-e2e-password" };
  process.env.PERF_DASHBOARD_USER = credentials.username;
  process.env.PERF_DASHBOARD_PASSWORD = credentials.password;
  return credentials;
});

describe("Performance dashboard (e2e)", () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
      bufferLogs: true,
    });
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    delete process.env.PERF_DASHBOARD_USER;
    delete process.env.PERF_DASHBOARD_PASSWORD;
  });

  const http = () => request(app.getHttpServer());

  it("serves the dashboard under the API prefix with the API's security headers", async () => {
    const res = await http().get("/api/ept/").expect(200);
    expect(res.headers["content-type"]).toMatch(/text\/html/);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["content-security-policy"]).toBeTruthy();
  });

  it("keeps the metrics behind its own sign-in", async () => {
    await http().get("/api/ept/api/metrics").expect(401);
    await http()
      .post("/api/ept/api/login")
      .send({ username: auth.username, password: "wrong-password-123" })
      .expect(401);
  });

  const metrics = async () => {
    const login = await http().post("/api/ept/api/login").send(auth).expect(200);
    const cookie = login.headers["set-cookie"] as unknown as string[];
    const res = await http().get("/api/ept/api/metrics").set("Cookie", cookie).expect(200);
    return res.body as Metrics;
  };

  it("has every feature on", async () => {
    const { features, settings } = await metrics();
    expect(features).toEqual({
      cache: true,
      compression: true,
      logging: true,
      rateLimit: true,
      queryHelper: true,
      tracing: true,
      health: true,
      alerts: true,
      history: true,
    });
    expect(settings?.rateLimit).toEqual({ max: 600, windowMs: 60_000 });
  });

  it("measures API requests by route and leaves out health checks", async () => {
    await http().get("/api/v1/health").expect(200);
    await http().get("/api/v1/vehicles").expect(401);

    const routes = Object.keys((await metrics()).routes);
    expect(routes).toContain("GET /api/v1/vehicles");
    expect(routes.some((route) => route.includes("/health"))).toBe(false);
  });

  it("logs each request under the API's own request id, with its database queries", async () => {
    const res = await http()
      .post("/api/v1/auth/login")
      .send({ email: "nobody@example.com", password: "not-a-real-password" })
      .expect(401);
    const id = res.headers["x-request-id"] as string;
    expect(id).toMatch(/^[\da-f]{8}-[\da-f]{4}-/); // the API's UUID, not the toolkit's req_…

    const entry = (await metrics()).recentLogs.find((log) => log.requestId === id);
    expect(entry?.queryCount).toBeGreaterThan(0);
  });

  it("keeps secret links off the dashboard", async () => {
    await http().get("/api/v1/calendar/secret-feed-token");
    await http().get("/api/v1/email/unsubscribe/secret-unsubscribe-token");

    expect(JSON.stringify(await metrics())).not.toMatch(/secret-(feed|unsubscribe)-token/);
  });

  it("never caches a signed-in request", async () => {
    const res = await http().get("/api/v1/vehicles").auth("any-token", { type: "bearer" });
    expect(res.headers["x-cache"]).toBeUndefined();
  });

  it("answers its own health check with the database's state", async () => {
    const res = await http().get("/api/ept-health").expect(200);
    expect(res.body).toMatchObject({ status: "ok", checks: { database: "ok" } });
  });
});
