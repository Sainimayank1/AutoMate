import type { AuthSession, VerificationSent } from "@automate/shared";
import { Body, Controller, HttpCode, HttpStatus, Post, Req, Res, UseGuards } from "@nestjs/common";
import { ApiOperation, type ApiResponseSchemaHost, ApiTags } from "@nestjs/swagger";
import { SkipThrottle, Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";

import {
  ApiEnvelopeResponse,
  ApiErrorResponses,
} from "@/common/decorators/api-response.decorators";
import { USER_PROFILE_SCHEMA } from "@/modules/users/users.constants";

import { CREDENTIALS_RATE_LIMIT, REFRESH_RATE_LIMIT } from "./auth.constants";
import { AuthService, type ClientInfo } from "./auth.service";
import type { AuthUser } from "./auth.types";
import { CurrentUser } from "./decorators/current-user.decorator";
import { Public } from "./decorators/public.decorator";
import {
  EmailRequestDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from "./dto/auth.dto";
import { TrustedOriginGuard } from "./guards/trusted-origin.guard";
import { RefreshCookieService } from "./refresh-cookie.service";

const AUTH_SESSION_SCHEMA: ApiResponseSchemaHost["schema"] = {
  type: "object",
  required: ["user", "accessToken", "expiresIn"],
  properties: {
    user: USER_PROFILE_SCHEMA,
    accessToken: { type: "string", description: "JWT. Send as `Authorization: Bearer <token>`." },
    expiresIn: { type: "integer", example: 7200, description: "Access-token lifetime in seconds" },
  },
};

const VERIFICATION_SENT_SCHEMA: ApiResponseSchemaHost["schema"] = {
  type: "object",
  required: ["email", "sent"],
  properties: {
    email: { type: "string", example: "arjun.mehta@example.in" },
    sent: {
      type: "boolean",
      description: "False only when the email couldn't be sent right now; try resending.",
    },
  },
};

const clientOf = (req: Request): ClientInfo => ({ userAgent: req.headers["user-agent"] });

/**
 * Email + password authentication. The routes that set or clear the httpOnly refresh cookie
 * (`automate_rt`, path `/api/v1/auth`) run the trusted-origin check, like every route here.
 * Public except "sign out everywhere", which needs the access token.
 */
@ApiTags("auth")
@UseGuards(TrustedOriginGuard)
@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly cookie: RefreshCookieService,
  ) {}

  @Post("register")
  @Public()
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle(CREDENTIALS_RATE_LIMIT)
  @ApiOperation({
    summary: "Create an account and email a 6-digit code",
    description:
      "Doesn't sign in. Answers the same for a taken address (its owner is emailed instead).",
  })
  @ApiEnvelopeResponse(VERIFICATION_SENT_SCHEMA, { status: HttpStatus.ACCEPTED })
  @ApiErrorResponses(400, 403, 429, 503)
  register(@Body() body: RegisterDto): Promise<VerificationSent> {
    return this.auth.register(body);
  }

  @Post("verify-email")
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle(CREDENTIALS_RATE_LIMIT)
  @ApiOperation({
    summary: "Verify the email with its code and sign in",
    description:
      "400 `CODE_INVALID` (with tries left in the message), `CODE_EXPIRED` or `CODE_ATTEMPTS_EXCEEDED`.",
  })
  @ApiEnvelopeResponse(AUTH_SESSION_SCHEMA)
  @ApiErrorResponses(400, 403, 429)
  async verifyEmail(
    @Body() body: VerifyEmailDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthSession> {
    return this.cookie.send(res, await this.auth.verifyEmail(body, clientOf(req)));
  }

  @Post("resend-verification")
  @Public()
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle(CREDENTIALS_RATE_LIMIT)
  @ApiOperation({
    summary: "Send a new verification code",
    description: "Same answer for any address. One code a minute and five an hour per account.",
  })
  @ApiEnvelopeResponse(VERIFICATION_SENT_SCHEMA, { status: HttpStatus.ACCEPTED })
  @ApiErrorResponses(400, 403, 429, 503)
  resendVerification(@Body() body: EmailRequestDto): Promise<VerificationSent> {
    return this.auth.resendVerification(body);
  }

  @Post("login")
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle(CREDENTIALS_RATE_LIMIT)
  @ApiOperation({
    summary: "Sign in with email and password",
    description:
      "403 `EMAIL_NOT_VERIFIED` when the password is right but the email isn't verified (a code is sent).",
  })
  @ApiEnvelopeResponse(AUTH_SESSION_SCHEMA)
  @ApiErrorResponses(400, 401, 403, 429)
  async login(
    @Body() body: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthSession> {
    return this.cookie.send(res, await this.auth.login(body, clientOf(req)));
  }

  @Post("refresh")
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle(REFRESH_RATE_LIMIT)
  @ApiOperation({
    summary: "Get a new access token from the refresh cookie",
    description:
      "Rotates the refresh cookie. A token that was already rotated ends its session. The web calls it on start-up and after a 401.",
  })
  @ApiEnvelopeResponse(AUTH_SESSION_SCHEMA)
  @ApiErrorResponses(401, 403)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthSession> {
    try {
      return this.cookie.send(res, await this.auth.refresh(this.cookie.read(req)));
    } catch (error) {
      this.cookie.clear(res); // don't leave a dead token in the browser
      throw error;
    }
  }

  @Post("logout")
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  // One indexed delete: other clients' requests from this IP must never be able to block a sign-out.
  @SkipThrottle()
  @ApiOperation({ summary: "Sign out this device" })
  @ApiErrorResponses(403)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(this.cookie.read(req));
    this.cookie.clear(res);
  }

  @Post("logout-all")
  @HttpCode(HttpStatus.NO_CONTENT)
  @SkipThrottle()
  @ApiOperation({ summary: "Sign out every device, this one included" })
  @ApiErrorResponses(401, 403)
  async logoutAll(
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.logoutAll(user.id);
    this.cookie.clear(res);
  }

  @Post("forgot-password")
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle(CREDENTIALS_RATE_LIMIT)
  @ApiOperation({
    summary: "Email a password-reset link",
    description:
      "Always 204, whether or not the address has an account. The link works once, for 30 minutes.",
  })
  @ApiErrorResponses(400, 403, 429, 503)
  forgotPassword(@Body() body: EmailRequestDto): Promise<void> {
    return this.auth.forgotPassword(body);
  }

  @Post("reset-password")
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle(CREDENTIALS_RATE_LIMIT)
  @ApiOperation({
    summary: "Set a new password from a reset link",
    description: "Signs every device out. 400 `LINK_EXPIRED` or `LINK_INVALID` for a dead link.",
  })
  @ApiErrorResponses(400, 403, 429)
  resetPassword(@Body() body: ResetPasswordDto): Promise<void> {
    return this.auth.resetPassword(body);
  }
}
