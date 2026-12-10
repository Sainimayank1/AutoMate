/**
 * Auth flow through the real HTTP pipeline and database (docker compose up -d).
 * Users are created under a throwaway domain and deleted afterwards. Emails are files written by
 * the local provider (setup-env.ts); support/accounts.ts reads codes and links from them.
 * Each route allows 10 requests a minute per IP, so arrange steps go through the services.
 */
import { randomUUID } from "node:crypto";

import type {
  ApiErrorResponse,
  ApiSuccessResponse,
  AuthSession,
  VerificationSent,
} from "@automate/shared";
import { JwtService } from "@nestjs/jwt";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AppModule } from "@/app.module";
import { configureApp } from "@/app.setup";
import { PrismaService } from "@/database/prisma.service";
import { AuthService } from "@/modules/auth/auth.service";

import { emailCount, lastCode, lastEmail, signUp as registerAndVerify } from "./support/accounts";

/** Unique per test file: files run in parallel and each cleans up only its own users. */
const DOMAIN = "auth.e2e.automate.test";
const PASSWORD = "Drive2026safe";
const AUTH = "/api/v1/auth";
const CHROME = "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";

const newEmail = () => `user-${randomUUID()}@${DOMAIN}`;
const values = (email: string, password = PASSWORD) => ({
  name: "Arjun Mehta",
  email,
  password,
  acceptedTerms: true,
});

describe("Auth (e2e)", () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let auth: AuthService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
      bufferLogs: true,
    });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    auth = app.get(AuthService);
  });

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { email: { endsWith: `@${DOMAIN}` } } });
    await app?.close();
  });

  const http = () => request(app.getHttpServer());
  const dataOf = <T>(res: request.Response) => (res.body as ApiSuccessResponse<T>).data;
  const sessionOf = (res: request.Response) => dataOf<AuthSession>(res);
  const errorOf = (res: request.Response) => res.body as ApiErrorResponse;

  /** The refresh cookie's Set-Cookie line, if the response set one. */
  const setCookieOf = (res: request.Response) =>
    ([] as string[])
      .concat(res.headers["set-cookie"] ?? [])
      .find((line) => line.startsWith("automate_rt="));
  /** "automate_rt=<token>", ready for a Cookie header. */
  const cookieOf = (res: request.Response) => setCookieOf(res)?.split(";")[0] ?? "";

  /** Arrange step: a verified user with a live session. */
  async function signUp(email = newEmail()) {
    const issued = await registerAndVerify(app, values(email));
    return { email, cookie: `automate_rt=${issued.refreshToken}`, session: issued.session };
  }

  /** Arrange step: registered, code emailed, not verified yet. */
  async function pending(email = newEmail()) {
    await auth.register(values(email));
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    return { email, user };
  }

  /** Moves this user's codes a minute back, past the resend cooldown. */
  const pastCooldown = (userId: string) =>
    prisma.authCode.updateMany({
      where: { userId },
      data: { createdAt: new Date(Date.now() - 61_000) },
    });

  const me = (accessToken: string) =>
    http().get("/api/v1/users/me").set("Authorization", `Bearer ${accessToken}`);

  describe("registration and verification", () => {
    it("registers without signing in, hashes the password and emails a 6-digit code", async () => {
      const email = newEmail();
      const res = await http()
        .post(`${AUTH}/register`)
        .send(values(`  ${email.toUpperCase()} `))
        .expect(202);
      expect(dataOf<VerificationSent>(res)).toEqual({ email, sent: true });
      expect(setCookieOf(res)).toBeUndefined();

      const stored = await prisma.user.findUniqueOrThrow({ where: { email } });
      expect(stored.emailVerifiedAt).toBeNull();
      expect(stored.passwordHash).toMatch(/^\$argon2id\$/);
      expect(stored.passwordHash).not.toContain(PASSWORD);

      expect((await lastEmail(email)).subject).toBe(
        "Verify your email to get started with AutoMate",
      );
      const code = await lastCode(email);
      // Only an HMAC of the code is stored.
      const row = await prisma.authCode.findFirstOrThrow({ where: { userId: stored.id } });
      expect(row.codeHash).not.toContain(code);
      expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBe(10 * 60 * 1000);
    });

    it("verifies with the code: signs in with a scoped httpOnly cookie and sends a welcome", async () => {
      const { email } = await pending();
      const res = await http()
        .post(`${AUTH}/verify-email`)
        .send({ email, otp: (await lastCode(email)).replace(/(\d{3})/, "$1 ") })
        .expect(200);
      const session = sessionOf(res);
      expect(session.user.email).toBe(email);
      expect(session.user).not.toHaveProperty("passwordHash");
      expect(session.expiresIn).toBe(2 * 60 * 60);
      expect(session.persistent).toBe(true);

      const cookie = setCookieOf(res);
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
      expect(cookie).toMatch(/SameSite=Lax/i);
      expect(cookie).toMatch(/Max-Age=2592000/);

      await me(session.accessToken).expect(200);
      const stored = await prisma.user.findUniqueOrThrow({ where: { email } });
      expect(stored.emailVerifiedAt).not.toBeNull();
      await expect.poll(async () => (await lastEmail(email)).subject).toBe("Welcome to AutoMate");
    });

    it("refuses a wrong code with tries left, then locks the code after five", async () => {
      const { email, user } = await pending();
      const code = await lastCode(email);
      const wrong = code === "000000" ? "111111" : "000000";

      const res = await http().post(`${AUTH}/verify-email`).send({ email, otp: wrong }).expect(400);
      expect(errorOf(res).error.code).toBe("CODE_INVALID");
      expect(errorOf(res).message).toBe("That code isn't right. 4 tries left.");

      for (let i = 0; i < 4; i += 1) {
        await auth.verifyEmail({ email, otp: wrong }, {}).catch(() => undefined);
      }
      // Even the right code is refused now.
      const locked = await http()
        .post(`${AUTH}/verify-email`)
        .send({ email, otp: code })
        .expect(400);
      expect(errorOf(locked).error.code).toBe("CODE_ATTEMPTS_EXCEEDED");
      const row = await prisma.authCode.findFirstOrThrow({ where: { userId: user.id } });
      expect(row.attempts).toBe(5);
    });

    it("refuses an expired code and a used one", async () => {
      const { email, user } = await pending();
      const code = await lastCode(email);
      await prisma.authCode.updateMany({
        where: { userId: user.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      const expired = await http()
        .post(`${AUTH}/verify-email`)
        .send({ email, otp: code })
        .expect(400);
      expect(errorOf(expired).error.code).toBe("CODE_EXPIRED");

      const { email: other } = await pending();
      const otherCode = await lastCode(other);
      await auth.verifyEmail({ email: other, otp: otherCode }, {});
      await expect(auth.verifyEmail({ email: other, otp: otherCode }, {})).rejects.toMatchObject({
        response: { code: "CODE_INVALID" },
      });
    });

    it("resends only after the cooldown, and a new code replaces the old one", async () => {
      const { email, user } = await pending();
      const first = await lastCode(email);
      const before = await emailCount(email);

      // Within the minute: the same answer, no new email (the first code still works).
      const res = await http().post(`${AUTH}/resend-verification`).send({ email }).expect(202);
      expect(dataOf<VerificationSent>(res)).toEqual({ email, sent: true });
      expect(await emailCount(email)).toBe(before);

      await pastCooldown(user.id);
      await http().post(`${AUTH}/resend-verification`).send({ email }).expect(202);
      expect(await emailCount(email)).toBe(before + 1);
      const second = await lastCode(email);
      if (second !== first) {
        await expect(auth.verifyEmail({ email, otp: first }, {})).rejects.toMatchObject({
          response: { code: "CODE_INVALID" },
        });
      }
      await auth.verifyEmail({ email, otp: second }, {});
    });

    it("answers a taken address exactly like a new one and emails its owner instead", async () => {
      const { email } = await signUp();
      const taken = await http()
        .post(`${AUTH}/register`)
        .send(values(email, "Other2026pass"))
        .expect(202);
      expect(dataOf<VerificationSent>(taken)).toEqual({ email, sent: true });
      expect((await lastEmail(email)).subject).toBe("You already have an AutoMate account");
      // The account and its password are untouched.
      await auth.login({ email, password: PASSWORD, rememberMe: true }, {});

      // Resending for an unknown or verified address answers the same, and sends nothing.
      const unknown = newEmail();
      const res = await http()
        .post(`${AUTH}/resend-verification`)
        .send({ email: unknown })
        .expect(202);
      expect(dataOf<VerificationSent>(res)).toEqual({ email: unknown, sent: true });
      expect(await emailCount(unknown)).toBe(0);
    });

    it("lets a new registration take over an address nobody verified", async () => {
      const { email, user } = await pending();
      await pastCooldown(user.id);
      await auth.register({ ...values(email, "Newer2026pass"), name: "Priya Nair" });
      const issued = await auth.verifyEmail({ email, otp: await lastCode(email) }, {});
      expect(issued.session.user).toMatchObject({ id: user.id, name: "Priya Nair" });
      await auth.login({ email, password: "Newer2026pass", rememberMe: true }, {});
    });

    it("validates registration and codes with per-field messages", async () => {
      const res = await http()
        .post(`${AUTH}/register`)
        .send({ name: "A", email: "not-an-email", password: "short", acceptedTerms: false })
        .expect(400);
      const fields = (errorOf(res).error.details as { field: string; message: string }[]).map(
        (detail) => `${detail.field}: ${detail.message}`,
      );
      expect(fields).toEqual(
        expect.arrayContaining([
          "name: Enter your full name",
          "email: Enter a valid email address",
          "password: Use at least 10 characters",
          "acceptedTerms: Accept the Terms of Service and Privacy Policy to continue",
        ]),
      );
      const otp = await http()
        .post(`${AUTH}/verify-email`)
        .send({ email: newEmail(), otp: "12ab56" })
        .expect(400);
      expect(errorOf(otp).error.details).toEqual([
        { field: "otp", message: "Enter the 6-digit code" },
      ]);
    });
  });

  describe("signing in", () => {
    it("gives the same 401 for a wrong password and an unknown email", async () => {
      const { email } = await signUp();
      const wrongPassword = await http()
        .post(`${AUTH}/login`)
        .send({ email, password: "Wrong2026pass" })
        .expect(401);
      const unknownEmail = await http()
        .post(`${AUTH}/login`)
        .send({ email: newEmail(), password: PASSWORD })
        .expect(401);
      expect(errorOf(wrongPassword).message).toBe("Incorrect email or password.");
      expect(errorOf(unknownEmail).message).toBe(errorOf(wrongPassword).message);
      expect(setCookieOf(wrongPassword)).toBeUndefined();
    });

    it("refuses an unverified account with the right password, and sends it a code", async () => {
      const { email, user } = await pending();
      await pastCooldown(user.id);
      const before = await emailCount(email);
      const res = await http()
        .post(`${AUTH}/login`)
        .send({ email, password: PASSWORD })
        .expect(403);
      expect(errorOf(res).error.code).toBe("EMAIL_NOT_VERIFIED");
      expect(setCookieOf(res)).toBeUndefined();
      expect(await emailCount(email)).toBe(before + 1);
    });

    it("signs in; without 'keep me signed in' the cookie ends with the browser session", async () => {
      const { email } = await signUp();
      const res = await http()
        .post(`${AUTH}/login`)
        .send({ email, password: PASSWORD, rememberMe: false })
        .expect(200);
      expect(sessionOf(res).user.email).toBe(email);
      expect(sessionOf(res).persistent).toBe(false);
      expect(setCookieOf(res)).not.toMatch(/Max-Age|Expires/i);
    });

    it("emails about a sign-in from a kind of device the account isn't signed in on", async () => {
      const email = newEmail();
      await registerAndVerify(app, values(email), { userAgent: CHROME });
      await expect.poll(async () => (await lastEmail(email)).subject).toBe("Welcome to AutoMate");
      await auth.login({ email, password: PASSWORD, rememberMe: true }, { userAgent: CHROME });
      const quiet = await emailCount(email);

      await auth.login({ email, password: PASSWORD, rememberMe: true }, { userAgent: IPHONE });
      await expect.poll(() => emailCount(email)).toBe(quiet + 1);
      const mail = await lastEmail(email);
      expect(mail.subject).toBe("New sign-in to your AutoMate account");
      expect(mail.text).toContain("Safari on iPhone");
    });

    it("refuses an expired access token", async () => {
      const { session } = await signUp();
      const jwt = app.get(JwtService);
      const { sub, sid } = jwt.decode<{ sub: string; sid: string }>(session.accessToken);
      const res = await me(jwt.sign({ sub, sid }, { expiresIn: -60 })).expect(401);
      expect(errorOf(res).error.code).toBe("UNAUTHORIZED");
    });
  });

  describe("sessions", () => {
    it("rotates the refresh token; a rotated one coming back ends the session", async () => {
      const { cookie: first, session } = await signUp();

      const rotated = await http().post(`${AUTH}/refresh`).set("Cookie", first).expect(200);
      const second = cookieOf(rotated);
      expect(second).not.toBe(first);
      await me(sessionOf(rotated).accessToken).expect(200);
      // "Keep me signed in" carries over, so the web app knows it may keep data for offline use.
      expect(sessionOf(rotated).persistent).toBe(true);

      // The first token again: someone holds a copy, so the whole session ends.
      const reused = await http().post(`${AUTH}/refresh`).set("Cookie", first).expect(401);
      expect(errorOf(reused).error.code).toBe("UNAUTHORIZED");
      expect(setCookieOf(reused)).toMatch(/automate_rt=;/); // cleared
      expect(await prisma.session.count({ where: { userId: session.user.id } })).toBe(0);
      await http().post(`${AUTH}/refresh`).set("Cookie", second).expect(401);
      await me(sessionOf(rotated).accessToken).expect(401);
    });

    it("logout ends the session for good and revokes its access token at once", async () => {
      const { cookie, session } = await signUp();
      await me(session.accessToken).expect(200);
      const res = await http().post(`${AUTH}/logout`).set("Cookie", cookie).expect(204);
      expect(setCookieOf(res)).toMatch(/automate_rt=;/);
      await http().post(`${AUTH}/refresh`).set("Cookie", cookie).expect(401);
      await me(session.accessToken).expect(401);
      // Logging out twice (or with no cookie) is harmless.
      await http().post(`${AUTH}/logout`).expect(204);
    });

    it("logout-all signs out every device, this one included", async () => {
      const { email, cookie, session: laptop } = await signUp();
      const phone = await auth.login({ email, password: PASSWORD, rememberMe: true }, {});
      expect(await prisma.session.count({ where: { userId: laptop.user.id } })).toBe(2);

      await http().post(`${AUTH}/logout-all`).expect(401); // needs the access token
      const res = await http()
        .post(`${AUTH}/logout-all`)
        .set("Authorization", `Bearer ${laptop.accessToken}`)
        .expect(204);
      expect(setCookieOf(res)).toMatch(/automate_rt=;/);

      await me(laptop.accessToken).expect(401);
      await me(phone.session.accessToken).expect(401);
      await http().post(`${AUTH}/refresh`).set("Cookie", cookie).expect(401);
      await http()
        .post(`${AUTH}/refresh`)
        .set("Cookie", `automate_rt=${phone.refreshToken}`)
        .expect(401);
    });

    it("refuses refresh without a cookie, and protected routes without a token", async () => {
      await http().post(`${AUTH}/refresh`).expect(401);
      await http().get("/api/v1/users/me").expect(401);
    });

    it("refuses the cookie routes from untrusted sites (CSRF)", async () => {
      const { cookie } = await signUp();
      const res = await http()
        .post(`${AUTH}/refresh`)
        .set("Origin", "https://evil.example")
        .set("Cookie", cookie)
        .expect(403);
      expect(errorOf(res).error.code).toBe("FORBIDDEN");
      await http()
        .post(`${AUTH}/refresh`)
        .set("Origin", "http://localhost:5173")
        .set("Cookie", cookie)
        .expect(200);
    });
  });

  describe("password reset", () => {
    const resetEmailSent = (email: string) =>
      expect
        .poll(async () => (await lastEmail(email)).subject)
        .toBe("Reset your AutoMate password");
    const tokenFrom = async (email: string) => {
      const token = /#token=([A-Za-z0-9_-]+)/.exec((await lastEmail(email)).text)?.[1];
      if (!token) throw new Error("No reset link");
      return token;
    };

    it("answers the same for any address and emails a link only to an account", async () => {
      const { email } = await signUp();
      const unknown = newEmail();
      const known = await http().post(`${AUTH}/forgot-password`).send({ email }).expect(204);
      const missing = await http()
        .post(`${AUTH}/forgot-password`)
        .send({ email: unknown })
        .expect(204);
      expect(known.body).toEqual(missing.body);
      await resetEmailSent(email);
      expect(await emailCount(unknown)).toBe(0);
      // The token travels after "#", so it never reaches a server log.
      expect((await lastEmail(email)).text).toMatch(/\/reset-password#token=/);
    });

    it("resets the password once, signs every device out and emails a notice", async () => {
      const { email, cookie, session } = await signUp();
      await auth.forgotPassword({ email });
      await resetEmailSent(email);
      const token = await tokenFrom(email);

      const weak = await http()
        .post(`${AUTH}/reset-password`)
        .send({ token, password: "short" })
        .expect(400);
      expect(errorOf(weak).error.code).toBe("VALIDATION_ERROR");

      await http()
        .post(`${AUTH}/reset-password`)
        .send({ token, password: "Better2027drive" })
        .expect(204);
      await me(session.accessToken).expect(401);
      await http().post(`${AUTH}/refresh`).set("Cookie", cookie).expect(401);
      await auth.login({ email, password: "Better2027drive", rememberMe: true }, {});
      await expect
        .poll(async () => (await lastEmail(email)).subject)
        .toBe("Your AutoMate password was changed");

      const again = await http()
        .post(`${AUTH}/reset-password`)
        .send({ token, password: "Another2027drive" })
        .expect(400);
      expect(errorOf(again).error.code).toBe("LINK_INVALID");
    });

    it("refuses an expired link, and a reset proves an unverified address", async () => {
      const { email, user } = await pending();
      await auth.forgotPassword({ email });
      await resetEmailSent(email);
      const token = await tokenFrom(email);
      await prisma.authCode.updateMany({
        where: { userId: user.id, purpose: "RESET_PASSWORD" },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      const expired = await http()
        .post(`${AUTH}/reset-password`)
        .send({ token, password: "Better2027drive" })
        .expect(400);
      expect(errorOf(expired).error.code).toBe("LINK_EXPIRED");

      await prisma.authCode.updateMany({
        where: { userId: user.id, purpose: "RESET_PASSWORD" },
        data: { expiresAt: new Date(Date.now() + 60_000) },
      });
      await auth.resetPassword({ token, password: "Better2027drive" });
      const stored = await prisma.user.findUniqueOrThrow({ where: { email } });
      expect(stored.emailVerifiedAt).not.toBeNull();
    });
  });
});
