/**
 * The daily reminder email through the real pipeline: who gets it, what it lists, once a day,
 * failures, and unsubscribing. Emails are files from the local provider (support/accounts.ts).
 * Notifications are inserted as events ("summary:e2e-…" keys): a sync keeps events, and the
 * monthly summary (off by default) never raises that key.
 */
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { addDays, type ApiSuccessResponse, todayIn, type UserPreferences } from "@automate/shared";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { AppModule } from "@/app.module";
import { configureApp } from "@/app.setup";
import { PrismaService } from "@/database/prisma.service";
import { EmailService } from "@/email/email.service";
import { mailFileName } from "@/email/local-email.provider";
import type { NotificationPriority } from "@/generated/prisma/client";
import { EmailDigestService } from "@/modules/notifications/email-digest.service";

import { signUp as registerAndVerify } from "./support/accounts";

const DOMAIN = "digest.e2e.automate.test";
const PREFS = "/api/v1/users/me/preferences";

describe("Reminder email (e2e)", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let digests: EmailDigestService;
  const today = todayIn("Asia/Kolkata", new Date());
  /** 9:00 AM India time on a day: inside the sending window. */
  const morning = (day: string) => new Date(`${day}T03:30:00.000Z`);

  beforeAll(async () => {
    process.env.APP_API_URL = "https://api.example.test";
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
      bufferLogs: true,
    });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    digests = app.get(EmailDigestService);
  });

  afterAll(async () => {
    delete process.env.APP_API_URL;
    vi.restoreAllMocks();
    await prisma?.user.deleteMany({ where: { email: { endsWith: `@${DOMAIN}` } } });
    await app?.close();
  });

  async function account() {
    const email = `digest-${randomUUID()}@${DOMAIN}`;
    const { session } = await registerAndVerify(
      app,
      { name: "Arjun Mehta", email, password: "Drive2026safe", acceptedTerms: true },
      {},
    );
    const { id } = await prisma.user.findUniqueOrThrow({ where: { email } });
    return { email, id, token: session.accessToken };
  }
  const prefs = (token: string) =>
    request(app.getHttpServer()).get(PREFS).auth(token, { type: "bearer" });
  const setEmail = (token: string, email: boolean) =>
    request(app.getHttpServer())
      .patch(PREFS)
      .auth(token, { type: "bearer" })
      .send({ notifications: { email } })
      .expect(200);
  const dataOf = <T>(res: request.Response) => (res.body as ApiSuccessResponse<T>).data;

  let seq = 0;
  async function notify(
    userId: string,
    title: string,
    priority: NotificationPriority,
    extra: { activeAt?: Date; pushedAt?: Date; readAt?: Date; dismissedAt?: Date } = {},
  ) {
    seq += 1;
    return prisma.notification.create({
      data: {
        userId,
        category: "REMINDERS",
        kind: "reminder.due",
        priority,
        dedupeKey: `summary:e2e-${randomUUID()}`,
        title,
        href: `/notifications/reminders?reminder=${seq}`,
        activeAt: extra.activeAt ?? new Date(),
        pushedAt: extra.pushedAt,
        readAt: extra.readAt,
        dismissedAt: extra.dismissedAt,
      },
    });
  }
  /**
   * The reminder emails sent to `to`, oldest first, as the local provider wrote them. Only these:
   * the welcome email is sent in the background after sign-up and would race a plain count.
   */
  async function reminderEmails(to: string) {
    const dir = process.env.EMAIL_LOCAL_DIR!;
    const suffix = `-${mailFileName(to)}.txt`;
    const names = (await readdir(dir)).filter((name) => name.endsWith(suffix)).sort();
    const emails = await Promise.all(
      names.map(async (name) => {
        const [head = "", ...body] = (await readFile(join(dir, name), "utf8")).split("\n\n");
        return { head, subject: /^Subject: (.*)$/m.exec(head)?.[1] ?? "", text: body.join("\n\n") };
      }),
    );
    return emails.filter((email) => / needs? your attention$/.test(email.subject));
  }
  const sentCount = async (to: string) => (await reminderEmails(to)).length;
  const lastReminder = async (to: string) => (await reminderEmails(to)).at(-1)!;
  const tokenIn = (text: string) => /unsubscribe#token=([A-Za-z0-9_-]+)/.exec(text)?.[1] ?? "";

  it("is off by default and sends nothing", async () => {
    const user = await account();
    expect(dataOf<UserPreferences>(await prefs(user.token)).notifications.email).toBe(false);
    await notify(user.id, "Renew FASTag KYC is due today", "HIGH");
    const before = await sentCount(user.email);
    await digests.dispatch(morning(today));
    expect(await sentCount(user.email)).toBe(before);
  });

  it("emails what's new since turning it on, HIGH and MEDIUM only, pushed or not, once a day", async () => {
    const user = await account();
    await notify(user.id, "Before opting in", "HIGH");
    await setEmail(user.token, true);
    const since = (await prisma.userPreference.findUniqueOrThrow({ where: { userId: user.id } }))
      .notifyEmailSince!;
    const after = new Date(since.getTime() + 1000);
    await notify(user.id, "Insurance expired on 1 Dec 2026", "HIGH", { activeAt: after });
    await notify(user.id, "Engine oil change is due", "MEDIUM", {
      activeAt: after,
      pushedAt: after,
    });
    await notify(user.id, "Low priority item", "LOW", { activeAt: after });
    await notify(user.id, "Already read", "HIGH", { activeAt: after, readAt: after });
    await notify(user.id, "Dismissed", "HIGH", { activeAt: after, dismissedAt: after });
    await notify(user.id, "Snoozed until next week", "HIGH", {
      activeAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });
    // activeAt is never later than now when the email is read; wait past `after`.
    await new Promise((resolve) => setTimeout(resolve, 1100));

    const before = await sentCount(user.email);
    await digests.dispatch(morning(today));
    expect(await sentCount(user.email)).toBe(before + 1);
    const email = await lastReminder(user.email);
    expect(email.subject).toBe("2 reminders need your attention");
    expect(email.text).toContain("Insurance expired on 1 Dec 2026 (Urgent · Reminders)");
    expect(email.text).toContain("Engine oil change is due (Reminders)");
    for (const left of [
      "Before opting in",
      "Low priority",
      "Already read",
      "Dismissed",
      "Snoozed",
    ]) {
      expect(email.text).not.toContain(left);
    }
    expect(email.head).toMatch(
      /^List-Unsubscribe: <https:\/\/api\.example\.test\/api\/v1\/email\/unsubscribe\/[A-Za-z0-9_-]{43}>$/m,
    );
    expect(email.head).toContain("List-Unsubscribe-Post: List-Unsubscribe=One-Click");
    const emailed = await prisma.notification.count({
      where: { userId: user.id, emailedAt: { not: null } },
    });
    expect(emailed).toBe(2);
    expect(dataOf<UserPreferences>(await prefs(user.token)).emailLastSentAt).not.toBeNull();

    // A later run the same day, even with something new, sends nothing more.
    await notify(user.id, "Came up after the email", "HIGH");
    await new Promise((resolve) => setTimeout(resolve, 10));
    await digests.dispatch(morning(today));
    expect(await sentCount(user.email)).toBe(before + 1);
    // The next day it goes.
    await digests.dispatch(morning(addDays(today, 1)));
    expect(await sentCount(user.email)).toBe(before + 2);
    expect((await lastReminder(user.email)).text).toContain("Came up after the email");
  });

  it("sends nothing before 8:00 AM India time, or with nothing new", async () => {
    const user = await account();
    await setEmail(user.token, true);
    await new Promise((resolve) => setTimeout(resolve, 5));
    const before = await sentCount(user.email);
    await digests.dispatch(morning(today)); // nothing new yet
    await notify(user.id, "Something new", "HIGH");
    await new Promise((resolve) => setTimeout(resolve, 5));
    await digests.dispatch(new Date(`${addDays(today, 1)}T02:00:00.000Z`)); // 07:30 IST
    expect(await sentCount(user.email)).toBe(before);
    expect(await prisma.emailDigest.count({ where: { userId: user.id } })).toBe(0);
  });

  it("lets only one of two overlapping runs send the day's email", async () => {
    const user = await account();
    await setEmail(user.token, true);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await notify(user.id, "Overlap check", "HIGH");
    await new Promise((resolve) => setTimeout(resolve, 5));
    const before = await sentCount(user.email);
    const sendTo = (
      digests as unknown as {
        sendTo: (id: string, day: string, timeZone: string) => Promise<boolean>;
      }
    ).sendTo.bind(digests);
    const results = await Promise.all([
      sendTo(user.id, today, "Asia/Kolkata"),
      sendTo(user.id, today, "Asia/Kolkata"),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await sentCount(user.email)).toBe(before + 1);
  });

  it("keeps a failed email's items for the next day instead of sending twice", async () => {
    const user = await account();
    await setEmail(user.token, true);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await notify(user.id, "Failed first time", "HIGH");
    await new Promise((resolve) => setTimeout(resolve, 5));
    const before = await sentCount(user.email);
    const email = app.get(EmailService);
    const send = email.reminderDigest.bind(email);
    // Fails for this user only: the run also reaches earlier tests' users.
    const spy = vi
      .spyOn(email, "reminderDigest")
      .mockImplementation((to, digest, token) =>
        to === user.email ? Promise.resolve(false) : send(to, digest, token),
      );
    await digests.dispatch(morning(today));
    spy.mockRestore();
    expect(await sentCount(user.email)).toBe(before);
    const failed = await prisma.emailDigest.findFirstOrThrow({ where: { userId: user.id } });
    expect(failed.status).toBe("FAILED");
    expect(
      await prisma.notification.count({ where: { userId: user.id, emailedAt: { not: null } } }),
    ).toBe(0);

    await digests.dispatch(morning(today)); // no second try the same day
    expect(await sentCount(user.email)).toBe(before);
    await digests.dispatch(morning(addDays(today, 1)));
    expect(await sentCount(user.email)).toBe(before + 1);
    expect((await lastReminder(user.email)).text).toContain("Failed first time");
  });

  it("skips unverified addresses and the master switch off", async () => {
    const unverified = await account();
    await setEmail(unverified.token, true);
    await prisma.user.update({ where: { id: unverified.id }, data: { emailVerifiedAt: null } });
    const muted = await account();
    await setEmail(muted.token, true);
    await request(app.getHttpServer())
      .patch(PREFS)
      .auth(muted.token, { type: "bearer" })
      .send({ notifications: { enabled: false } })
      .expect(200);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await notify(unverified.id, "Unverified", "HIGH");
    await notify(muted.id, "Muted", "HIGH");
    await new Promise((resolve) => setTimeout(resolve, 5));
    const counts = [await sentCount(unverified.email), await sentCount(muted.email)];
    await digests.dispatch(morning(today));
    expect([await sentCount(unverified.email), await sentCount(muted.email)]).toEqual(counts);
  });

  it("unsubscribes from the email's link or in one click, safely repeated, and turns back on", async () => {
    const user = await account();
    await setEmail(user.token, true);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await notify(user.id, "Unsubscribe check", "HIGH");
    await new Promise((resolve) => setTimeout(resolve, 5));
    await digests.dispatch(morning(today));
    const token = tokenIn((await lastReminder(user.email)).text);
    expect(token).toHaveLength(43);
    const server = app.getHttpServer();

    // Opening the header's link changes nothing: it goes to the page that asks first.
    const opened = await request(server).get(`/api/v1/email/unsubscribe/${token}`).expect(303);
    expect(opened.headers.location).toMatch(/\/unsubscribe#token=/);
    expect(dataOf<UserPreferences>(await prefs(user.token)).notifications.email).toBe(true);

    await request(server).post("/api/v1/email/unsubscribe").send({ token }).expect(204);
    expect(dataOf<UserPreferences>(await prefs(user.token)).notifications.email).toBe(false);
    await request(server).post("/api/v1/email/unsubscribe").send({ token }).expect(204);
    await request(server)
      .post(`/api/v1/email/unsubscribe/${token}`)
      .type("form")
      .send("List-Unsubscribe=One-Click")
      .expect(200);
    await request(server)
      .post("/api/v1/email/unsubscribe")
      .send({ token: "A".repeat(43) })
      .expect(404);
    await request(server).post("/api/v1/email/unsubscribe").send({}).expect(400);

    // Back on: a new start, so nothing from before comes in a backlog.
    await setEmail(user.token, true);
    const row = await prisma.userPreference.findUniqueOrThrow({ where: { userId: user.id } });
    expect(row.notifyEmail).toBe(true);
    expect(row.notifyEmailSince!.getTime()).toBeGreaterThan(Date.now() - 5000);
  });
});
