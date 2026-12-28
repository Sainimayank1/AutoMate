import {
  type AuthSession,
  type EmailRequestValues,
  ErrorCode,
  type LoginValues,
  type RegisterValues,
  type ResetPasswordValues,
  type VerificationSent,
  type VerifyEmailValues,
} from "@automate/shared";
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";

import { PrismaService } from "@/database/prisma.service";
import { EmailService } from "@/email/email.service";
import type { User } from "@/generated/prisma/client";
import { UsersService } from "@/modules/users/users.service";
import { RegionalService } from "@/regional/regional.service";

import {
  ACCESS_TOKEN_TTL_SECONDS,
  BREACHED_PASSWORD_MESSAGE,
  INVALID_CREDENTIALS_MESSAGE,
  SESSION_EXPIRED_MESSAGE,
  SESSION_TTL_MS,
} from "./auth.constants";
import type { AccessTokenPayload } from "./auth.types";
import { AuthCodesService, type OtpCheck } from "./auth-codes.service";
import { deviceName } from "./device";
import { PasswordService } from "./password.service";
import { PwnedPasswordsService } from "./pwned-passwords.service";
import { hashToken, newToken } from "./tokens";

export interface ClientInfo {
  userAgent?: string;
}

/** What a successful sign-in produces. The controller puts `refreshToken` in the cookie, never the body. */
export interface IssuedSession {
  session: AuthSession;
  refreshToken: string;
  persistent: boolean;
}

const sessionExpiry = () => new Date(Date.now() + SESSION_TTL_MS);

/** The API error for a code that didn't work, by reason. */
export function codeError(check: Exclude<OtpCheck, { ok: true }>) {
  if (check.reason === "invalid") {
    const { triesLeft } = check;
    return new BadRequestException({
      code: ErrorCode.CODE_INVALID,
      message:
        triesLeft > 0
          ? `That code isn't right. ${triesLeft} ${triesLeft === 1 ? "try" : "tries"} left.`
          : "That code isn't right.",
    });
  }
  return new BadRequestException(
    check.reason === "expired"
      ? { code: ErrorCode.CODE_EXPIRED, message: "This code has expired. Send a new one." }
      : {
          code: ErrorCode.CODE_ATTEMPTS_EXCEEDED,
          message: "Too many wrong codes. Send a new one.",
        },
  );
}

/**
 * Email + password accounts. Registering never signs in: the address is proven with an emailed
 * code first, and only then is a session started. Answers about an address are the same whether
 * or not it has an account (registration, resending, forgotten passwords), so accounts can't be
 * discovered through them. Design: docs/architecture/authentication.md.
 */
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  /** Verified against when the email is unknown, so a miss takes as long as a wrong password. */
  private dummyHash?: Promise<string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
    private readonly passwords: PasswordService,
    private readonly pwned: PwnedPasswordsService,
    private readonly codes: AuthCodesService,
    private readonly email: EmailService,
    private readonly jwt: JwtService,
    private readonly regional: RegionalService,
  ) {}

  /**
   * A new account waits for its code. A verified address gets a "you already have an account"
   * email instead; an unverified one is taken over by the newest registration (whoever reads the
   * inbox wins), so nobody can hold an address they don't own.
   */
  async register(input: RegisterValues): Promise<VerificationSent> {
    this.email.assertAvailable();
    await this.assertNotBreached(input.password, "password");
    // Hashed on every path, so a taken address answers as slowly as a new one.
    const passwordHash = await this.passwords.hash(input.password);
    const existing = await this.users.findByEmail(input.email);
    if (existing?.emailVerifiedAt) {
      return { email: input.email, sent: await this.email.accountExists(existing.email) };
    }
    // A concurrent duplicate still hits the unique index (P2002 → 409).
    const user = existing
      ? await this.users.replaceUnverified(existing.id, { name: input.name, passwordHash })
      : await this.users.create({ name: input.name, email: input.email, passwordHash });
    return { email: user.email, sent: await this.sendVerificationCode(user) };
  }

  /** The code proves the address: the account is verified and signed in. */
  async verifyEmail(input: VerifyEmailValues, client: ClientInfo): Promise<IssuedSession> {
    const user = await this.users.findByEmail(input.email);
    if (!user || user.emailVerifiedAt)
      throw codeError({ ok: false, reason: "invalid", triesLeft: 0 });
    const check = await this.codes.useOtp(user.id, "VERIFY_EMAIL", input.otp);
    if (!check.ok) throw codeError(check);

    const verified = await this.users.markVerified(user.id);
    this.logger.log(`User ${user.id} verified their email`);
    void this.email.welcome(verified.email);
    return this.startSession(verified, true, client);
  }

  /** Same answer for any address; only an unverified account gets a code (cooldown permitting). */
  async resendVerification({ email }: EmailRequestValues): Promise<VerificationSent> {
    this.email.assertAvailable();
    const user = await this.users.findByEmail(email);
    const sent = user && !user.emailVerifiedAt ? await this.sendVerificationCode(user) : true;
    return { email, sent };
  }

  async login(input: LoginValues, client: ClientInfo): Promise<IssuedSession> {
    const user = await this.users.findByEmail(input.email);
    const hash = user?.passwordHash ?? (await (this.dummyHash ??= this.passwords.hash(newToken())));
    const valid = await this.passwords.verify(hash, input.password);
    // Same message for unknown email and wrong password, so accounts can't be discovered here.
    if (!user || !valid) throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
    // Only after the right password, so this reveals nothing about the address.
    if (!user.emailVerifiedAt) {
      const sent = this.email.available && (await this.sendVerificationCode(user));
      throw new ForbiddenException({
        code: ErrorCode.EMAIL_NOT_VERIFIED,
        message: sent
          ? `Verify your email to log in. We've sent a code to ${user.email}.`
          : "Verify your email to log in. We couldn't send a code just now: choose Resend code in a minute.",
      });
    }

    const device = deviceName(client.userAgent ?? null);
    const others = await this.prisma.session.findMany({
      where: { userId: user.id, expiresAt: { gt: new Date() } },
      select: { userAgent: true },
    });
    const issued = await this.startSession(user, input.rememberMe, client);
    // A sign-in from a kind of device none of the current sessions is on. Nothing fancier (no IP
    // risk scoring): with no other session there's nothing to compare against, so no email.
    if (others.length && !others.some((session) => deviceName(session.userAgent) === device)) {
      void this.email.newSignIn(user.email, device, new Date(), await this.regional.text(user.id));
    }
    return issued;
  }

  /**
   * Rotates the refresh token: the presented one stops working as soon as this returns. A token
   * that was already rotated coming back means someone else holds a copy, so its session ends.
   */
  async refresh(token: string | undefined): Promise<IssuedSession> {
    if (!token) throw new UnauthorizedException(SESSION_EXPIRED_MESSAGE);
    const tokenHash = hashToken(token);
    const session = await this.prisma.session.findUnique({
      where: { tokenHash },
      include: { user: true },
    });
    if (!session) {
      const reused = await this.prisma.session.findUnique({
        where: { previousTokenHash: tokenHash },
        select: { id: true, userId: true },
      });
      if (reused) {
        await this.prisma.session.deleteMany({ where: { id: reused.id } });
        this.logger.warn(
          `Refresh token reused on session ${reused.id} of user ${reused.userId}; signed out`,
        );
      }
      throw new UnauthorizedException(SESSION_EXPIRED_MESSAGE);
    }
    if (session.expiresAt <= new Date()) {
      await this.prisma.session.deleteMany({ where: { id: session.id } });
      throw new UnauthorizedException(SESSION_EXPIRED_MESSAGE);
    }

    const refreshToken = newToken();
    // Matching the old hash makes rotation atomic: of two concurrent refreshes with one token, one wins.
    const { count } = await this.prisma.session.updateMany({
      where: { id: session.id, tokenHash },
      data: {
        tokenHash: hashToken(refreshToken),
        previousTokenHash: tokenHash,
        expiresAt: sessionExpiry(),
        lastUsedAt: new Date(),
      },
    });
    if (count === 0) throw new UnauthorizedException(SESSION_EXPIRED_MESSAGE);

    return {
      session: await this.authSession(session.user, session.id, session.persistent),
      refreshToken,
      persistent: session.persistent,
    };
  }

  /** Ends this device's session. Idempotent: an unknown or missing token is not an error. */
  async logout(token: string | undefined): Promise<void> {
    if (token) await this.prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
  }

  /** Ends every session of the user, this one included. */
  async logoutAll(userId: string): Promise<void> {
    const { count } = await this.prisma.session.deleteMany({ where: { userId } });
    this.logger.log(`User ${userId} signed out everywhere (${count} sessions)`);
  }

  /** Always the same quiet answer; an account (verified or not) gets a link, cooldown permitting. */
  async forgotPassword({ email }: EmailRequestValues): Promise<void> {
    this.email.assertAvailable();
    const user = await this.users.findByEmail(email);
    if (!user) return;
    const token = await this.codes.issueResetToken(user.id);
    // Not awaited: the answer mustn't take longer when an email goes out.
    if (token) void this.email.passwordReset(user.email, token);
  }

  /**
   * A new password from a reset link. The link proves the inbox, so the email counts as verified;
   * every session ends (whoever had the old password is out).
   */
  async resetPassword({ token, password }: ResetPasswordValues): Promise<void> {
    await this.assertNotBreached(password, "password");
    const check = await this.codes.useResetToken(token);
    if (!check.ok) {
      throw new BadRequestException(
        check.reason === "expired"
          ? { code: ErrorCode.LINK_EXPIRED, message: "This link has expired. Ask for a new one." }
          : {
              code: ErrorCode.LINK_INVALID,
              message: "This link has already been used or isn't valid.",
            },
      );
    }
    const passwordHash = await this.passwords.hash(password);
    const now = new Date();
    const [user] = await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: check.userId }, data: { passwordHash } }),
      this.prisma.user.updateMany({
        where: { id: check.userId, emailVerifiedAt: null },
        data: { emailVerifiedAt: now },
      }),
      this.prisma.session.deleteMany({ where: { userId: check.userId } }),
      // Whoever had the old password may have connected an app or made a credential with it.
      this.prisma.mcpAuthCode.deleteMany({ where: { userId: check.userId } }),
      this.prisma.mcpConnection.deleteMany({ where: { userId: check.userId } }),
    ]);
    await this.codes.revoke(check.userId, "RESET_PASSWORD");
    this.logger.log(`User ${check.userId} reset their password; all sessions signed out`);
    void this.email.passwordChanged(user.email, now, await this.regional.text(check.userId), true);
  }

  /** Refuses passwords from known breaches, on the given form field. */
  private async assertNotBreached(password: string, field: string): Promise<void> {
    if (await this.pwned.isBreached(password)) {
      throw new BadRequestException({
        message: BREACHED_PASSWORD_MESSAGE,
        details: [{ field, message: BREACHED_PASSWORD_MESSAGE }],
      });
    }
  }

  /** A fresh code, unless one went out under a minute ago (that one still works) or the hour's cap is hit. */
  private async sendVerificationCode(user: User): Promise<boolean> {
    const code = await this.codes.issueOtp(user.id, "VERIFY_EMAIL");
    return code ? this.email.verificationCode(user.email, code) : true;
  }

  private async startSession(
    user: User,
    persistent: boolean,
    client: ClientInfo,
  ): Promise<IssuedSession> {
    const refreshToken = newToken();
    const [, session] = await this.prisma.$transaction([
      // Housekeeping: drop this user's expired sessions so the table can't grow without bound.
      this.prisma.session.deleteMany({ where: { userId: user.id, expiresAt: { lt: new Date() } } }),
      this.prisma.session.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(refreshToken),
          persistent,
          expiresAt: sessionExpiry(),
          userAgent: client.userAgent?.slice(0, 255),
        },
      }),
    ]);
    return {
      session: await this.authSession(user, session.id, persistent),
      refreshToken,
      persistent,
    };
  }

  /** The access token names its session, so deleting the session revokes the token at once. */
  private async authSession(
    user: User,
    sessionId: string,
    persistent: boolean,
  ): Promise<AuthSession> {
    const payload: AccessTokenPayload = { sub: user.id, sid: sessionId };
    return {
      user: await this.users.profile(user),
      accessToken: this.jwt.sign(payload),
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      persistent,
    };
  }
}
