/**
 * The private calendar feed through the real pipeline: the link's lifecycle, what the feed holds,
 * and that a link only ever shows its own user's items.
 */
import { randomUUID } from "node:crypto";

import {
  addDays,
  type ApiSuccessResponse,
  type CalendarFeedLink,
  todayIn,
  type UserPreferences,
  type Vehicle,
} from "@automate/shared";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AppModule } from "@/app.module";
import { configureApp } from "@/app.setup";
import { PrismaService } from "@/database/prisma.service";

import { signUp as registerAndVerify } from "./support/accounts";

const DOMAIN = "calendar.e2e.automate.test";
const FEED = "/api/v1/users/me/calendar-feed";

describe("Calendar feed (e2e)", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const today = todayIn("Asia/Kolkata", new Date());

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
      bufferLogs: true,
    });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { email: { endsWith: `@${DOMAIN}` } } });
    await app?.close();
  });

  const signUp = async (name: string) =>
    (
      await registerAndVerify(
        app,
        {
          name,
          email: `calendar-${randomUUID()}@${DOMAIN}`,
          password: "Drive2026safe",
          acceptedTerms: true,
        },
        {},
      )
    ).session.accessToken;
  const as = (token: string) => ({
    get: (url: string) => request(app.getHttpServer()).get(url).auth(token, { type: "bearer" }),
    post: (url: string, body?: object) =>
      request(app.getHttpServer()).post(url).auth(token, { type: "bearer" }).send(body),
    delete: (url: string) =>
      request(app.getHttpServer()).delete(url).auth(token, { type: "bearer" }),
  });
  const dataOf = <T>(res: request.Response) => (res.body as ApiSuccessResponse<T>).data;
  const fetchFeed = (token: string) =>
    request(app.getHttpServer()).get(`/api/v1/calendar/${token}.ics`);

  async function car(token: string, registrationNumber: string) {
    return dataOf<Vehicle>(
      await as(token)
        .post("/api/v1/vehicles", {
          make: "Hyundai",
          model: "Creta",
          manufacturingYear: 2024,
          category: "SUV",
          registrationNumber,
          fuelType: "PETROL",
          transmission: "MANUAL",
          ownershipType: "OWNED",
          odometerKm: 12000,
        })
        .expect(201),
    );
  }

  it("serves the user's items to a fresh link, never the registration number", async () => {
    const token = await signUp("Arjun Mehta");
    const plate = `HR26CF${Math.floor(1000 + Math.random() * 9000)}`;
    const vehicle = await car(token, plate);
    await as(token)
      .post("/api/v1/documents", {
        vehicleId: vehicle.id,
        type: "INSURANCE",
        name: "Insurance",
        number: "POL-778899",
        expiryDate: addDays(today, 40),
      })
      .expect(201);
    await as(token)
      .post("/api/v1/reminders", { title: "Check tyre pressure", dueDate: addDays(today, 5) })
      .expect(201);

    expect(
      dataOf<UserPreferences>(await as(token).get("/api/v1/users/me/preferences")).calendarFeed,
    ).toEqual({ enabled: false, createdAt: null, lastAccessedAt: null });
    const link = dataOf<CalendarFeedLink>(await as(token).post(FEED).expect(201));
    expect(link.token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const res = await fetchFeed(link.token).expect(200);
    expect(res.headers["content-type"]).toBe("text/calendar; charset=utf-8");
    expect(res.headers["cache-control"]).toBe("private, no-store");
    const ics = res.text;
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("SUMMARY:Insurance expires · Hyundai Creta");
    expect(ics).toContain(`DTSTART;VALUE=DATE:${addDays(today, 40).replace(/-/g, "")}`);
    expect(ics).toContain("SUMMARY:Reminder: Check tyre pressure");
    expect(ics).not.toContain(plate);
    expect(ics).not.toContain("POL-778899");
    expect(ics).not.toContain(vehicle.id);

    const prefs = dataOf<UserPreferences>(await as(token).get("/api/v1/users/me/preferences"));
    expect(prefs.calendarFeed.enabled).toBe(true);
    expect(prefs.calendarFeed.createdAt).toBe(link.createdAt);
    expect(prefs.calendarFeed.lastAccessedAt).not.toBeNull();
    // Only the hash is kept.
    const row = await prisma.userPreference.findFirst({
      where: { user: { vehicles: { some: { id: vehicle.id } } } },
    });
    expect(row?.calendarFeedTokenHash).toBeTruthy();
    expect(row?.calendarFeedTokenHash).not.toBe(link.token);
  });

  it("stops the old link when a new one is made, and every link when it's turned off", async () => {
    const token = await signUp("Meera Iyer");
    const first = dataOf<CalendarFeedLink>(await as(token).post(FEED).expect(201));
    const second = dataOf<CalendarFeedLink>(await as(token).post(FEED).expect(201));
    expect(second.token).not.toBe(first.token);
    await fetchFeed(first.token).expect(404);
    await fetchFeed(second.token).expect(200);

    await as(token).delete(FEED).expect(204);
    await fetchFeed(second.token).expect(404);
    expect(
      dataOf<UserPreferences>(await as(token).get("/api/v1/users/me/preferences")).calendarFeed,
    ).toEqual({ enabled: false, createdAt: null, lastAccessedAt: null });
    // Turning off twice is fine.
    await as(token).delete(FEED).expect(204);
  });

  it("shows each link only its own user's items", async () => {
    const owner = await signUp("Kabir Singh");
    const other = await signUp("Zoya Khan");
    await as(owner)
      .post("/api/v1/reminders", { title: "Owner only reminder", dueDate: addDays(today, 3) })
      .expect(201);
    await as(other)
      .post("/api/v1/reminders", { title: "Other user reminder", dueDate: addDays(today, 3) })
      .expect(201);
    const link = dataOf<CalendarFeedLink>(await as(owner).post(FEED).expect(201));
    const ics = (await fetchFeed(link.token).expect(200)).text;
    expect(ics).toContain("Owner only reminder");
    expect(ics).not.toContain("Other user reminder");
  });

  it("answers the same 404 for wrong, malformed and extension-less links", async () => {
    const token = await signUp("Dev Patel");
    const link = dataOf<CalendarFeedLink>(await as(token).post(FEED).expect(201));
    const wrong = await fetchFeed("A".repeat(43)).expect(404);
    const malformed = await fetchFeed("not a token").expect(404);
    await request(app.getHttpServer()).get(`/api/v1/calendar/${link.token}`).expect(404);
    const code = (res: request.Response) => (res.body as { error?: { code?: string } }).error?.code;
    expect(code(wrong)).toBe(code(malformed));
  });

  it("needs a session to make or turn off a link", async () => {
    await request(app.getHttpServer()).post(FEED).expect(401);
    await request(app.getHttpServer()).delete(FEED).expect(401);
  });
});
