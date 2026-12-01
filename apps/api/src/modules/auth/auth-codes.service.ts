import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

import {
  RESEND_COOLDOWN_SECONDS,
  RESET_LINK_MINUTES,
  VERIFICATION_CODE_ATTEMPTS,
  VERIFICATION_CODE_MINUTES,
} from "@automate/shared";
import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import type { Env } from "@/config/env.validation";
import { PrismaService } from "@/database/prisma.service";
import type { AuthCodePurpose } from "@/generated/prisma/client";

import { hashToken, newToken } from "./tokens";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
/** How many codes or links one account can be sent in an hour, on top of the 60 s cooldown. */
const PER_HOUR: Record<AuthCodePurpose, number> = {
  VERIFY_EMAIL: 5,
  CHANGE_EMAIL: 5,
  RESET_PASSWORD: 3,
};

type OtpPurpose = Extract<AuthCodePurpose, "VERIFY_EMAIL" | "CHANGE_EMAIL">;

export type OtpCheck =
  | { ok: true; email: string | null }
  | { ok: false; reason: "invalid"; triesLeft: number }
  | { ok: false; reason: "expired" | "attempts" };

export type ResetCheck =
  { ok: true; userId: string } | { ok: false; reason: "invalid" | "expired" };

/**
 * One-time secrets sent by email (auth_codes). A new one replaces the open one of its kind; sending
 * is limited by a cooldown and an hourly cap per account; only hashes are stored. 6-digit codes are
 * HMAC'd with a server secret (a plain hash of a million values is trivial to reverse) and take
 * VERIFICATION_CODE_ATTEMPTS wrong tries.
 */
@Injectable()
export class AuthCodesService {
  private readonly secret: string;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService<Env, true>,
  ) {
    this.secret = config.get("JWT_ACCESS_SECRET", { infer: true });
  }

  /** A new 6-digit code, or null while sending is on cooldown or capped. */
  async issueOtp(userId: string, purpose: OtpPurpose, email?: string): Promise<string | null> {
    const otp = randomInt(0, 1_000_000).toString().padStart(6, "0");
    const issued = await this.issue(userId, purpose, this.otpHash(userId, purpose, otp), {
      ttlMs: VERIFICATION_CODE_MINUTES * MINUTE_MS,
      email,
    });
    return issued ? otp : null;
  }

  /** A new reset-link token, or null while sending is on cooldown or capped. */
  async issueResetToken(userId: string): Promise<string | null> {
    const token = newToken();
    const issued = await this.issue(userId, "RESET_PASSWORD", hashToken(token), {
      ttlMs: RESET_LINK_MINUTES * MINUTE_MS,
    });
    return issued ? token : null;
  }

  /** Checks the latest code of its kind; a right one is used up, a wrong one costs a try. */
  async useOtp(userId: string, purpose: OtpPurpose, otp: string): Promise<OtpCheck> {
    const code = await this.prisma.authCode.findFirst({
      where: { userId, purpose, usedAt: null },
      orderBy: { createdAt: "desc" },
    });
    if (!code) return { ok: false, reason: "invalid", triesLeft: 0 };
    if (code.expiresAt <= new Date()) return { ok: false, reason: "expired" };
    if (code.attempts >= VERIFICATION_CODE_ATTEMPTS) return { ok: false, reason: "attempts" };

    if (!sameHash(code.codeHash, this.otpHash(userId, purpose, otp))) {
      // Guarded by the attempt count, so concurrent guesses can't go past the limit.
      const { count } = await this.prisma.authCode.updateMany({
        where: { id: code.id, attempts: { lt: VERIFICATION_CODE_ATTEMPTS } },
        data: { attempts: { increment: 1 } },
      });
      const triesLeft = VERIFICATION_CODE_ATTEMPTS - code.attempts - 1;
      return count === 0 || triesLeft <= 0
        ? { ok: false, reason: "attempts" }
        : { ok: false, reason: "invalid", triesLeft };
    }
    // Only one request can use a code.
    const { count } = await this.prisma.authCode.updateMany({
      where: { id: code.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    return count === 1
      ? { ok: true, email: code.email }
      : { ok: false, reason: "invalid", triesLeft: 0 };
  }

  /** Uses up a reset link's token. */
  async useResetToken(token: string): Promise<ResetCheck> {
    const code = await this.prisma.authCode.findFirst({
      where: { codeHash: hashToken(token), purpose: "RESET_PASSWORD" },
    });
    if (!code || code.usedAt) return { ok: false, reason: "invalid" };
    if (code.expiresAt <= new Date()) return { ok: false, reason: "expired" };
    const { count } = await this.prisma.authCode.updateMany({
      where: { id: code.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    return count === 1 ? { ok: true, userId: code.userId } : { ok: false, reason: "invalid" };
  }

  /** The address the open, unexpired code of a kind is for (CHANGE_EMAIL); null without one. */
  async openEmail(userId: string, purpose: OtpPurpose): Promise<string | null> {
    const code = await this.prisma.authCode.findFirst({
      where: { userId, purpose, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
      select: { email: true },
    });
    return code?.email ?? null;
  }

  /** Ends every open code of a kind, e.g. other reset links once the password is reset. */
  async revoke(userId: string, purpose: AuthCodePurpose): Promise<void> {
    await this.prisma.authCode.updateMany({
      where: { userId, purpose, usedAt: null },
      data: { usedAt: new Date() },
    });
  }

  private async issue(
    userId: string,
    purpose: AuthCodePurpose,
    codeHash: string,
    { ttlMs, email }: { ttlMs: number; email?: string },
  ): Promise<boolean> {
    const now = Date.now();
    return this.prisma.$transaction(async (tx) => {
      const recent = await tx.authCode.findMany({
        where: { userId, purpose, createdAt: { gt: new Date(now - HOUR_MS) } },
        select: { createdAt: true },
        orderBy: { createdAt: "desc" },
      });
      const last = recent[0]?.createdAt.getTime() ?? 0;
      if (now - last < RESEND_COOLDOWN_SECONDS * 1000 || recent.length >= PER_HOUR[purpose]) {
        return false;
      }
      await tx.authCode.updateMany({
        where: { userId, purpose, usedAt: null },
        data: { usedAt: new Date(now) },
      });
      // Housekeeping: a day of rows covers the hourly cap; older ones only take space.
      await tx.authCode.deleteMany({
        where: { userId, createdAt: { lt: new Date(now - 24 * HOUR_MS) } },
      });
      await tx.authCode.create({
        // The app's clock, like the cooldown checks that read it.
        data: {
          userId,
          purpose,
          codeHash,
          email,
          createdAt: new Date(now),
          expiresAt: new Date(now + ttlMs),
        },
      });
      return true;
    });
  }

  private otpHash(userId: string, purpose: AuthCodePurpose, otp: string) {
    return createHmac("sha256", this.secret)
      .update(`auth-code:${purpose}:${userId}:${otp}`)
      .digest("base64url");
  }
}

function sameHash(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
