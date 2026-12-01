import { RESET_LINK_MINUTES, VERIFICATION_CODE_MINUTES } from "@automate/shared";
import { Inject, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import type { Env } from "@/config/env.validation";

import { EMAIL_PROVIDER, type EmailProvider } from "./email.provider";
import { type RenderedEmail, templates } from "./templates/templates";

export const EMAIL_UNAVAILABLE_MESSAGE =
  "Email isn't set up on this server yet, so new accounts and password resets aren't available.";

/**
 * The emails AutoMate sends. Each method renders a template and hands it to the provider; a
 * failure is logged (never the content: it holds codes and links) and reported as `false`, so a
 * flaky provider never breaks the request that triggered the email.
 */
@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly webUrl: string;

  constructor(
    @Inject(EMAIL_PROVIDER) private readonly provider: EmailProvider | null,
    config: ConfigService<Env, true>,
  ) {
    this.webUrl = config.get("APP_WEB_URL", { infer: true });
  }

  /** False in production without a provider. */
  get available(): boolean {
    return this.provider !== null;
  }

  /** Sign-up and password reset can't work without email: say so instead of failing quietly. */
  assertAvailable(): void {
    if (!this.provider) throw new ServiceUnavailableException(EMAIL_UNAVAILABLE_MESSAGE);
  }

  verificationCode(to: string, code: string) {
    return this.deliver(
      to,
      templates.verificationCode({ code, minutes: VERIFICATION_CODE_MINUTES }),
    );
  }

  emailChangeCode(to: string, code: string) {
    return this.deliver(
      to,
      templates.emailChangeCode({ code, minutes: VERIFICATION_CODE_MINUTES }),
    );
  }

  /** To the old address, after the change: the owner hears about it even if someone else did it. */
  emailChanged(to: string, newEmail: string, at: Date) {
    return this.deliver(to, templates.emailChanged({ newEmail, at }));
  }

  welcome(to: string) {
    return this.deliver(to, templates.welcome({ appUrl: this.link("/dashboard") }));
  }

  /** The token goes after `#`, so it never reaches a server log or a Referer header. */
  passwordReset(to: string, token: string) {
    return this.deliver(
      to,
      templates.passwordReset({
        email: to,
        link: this.link(`/reset-password#token=${token}`),
        minutes: RESET_LINK_MINUTES,
      }),
    );
  }

  passwordChanged(to: string, at: Date, everywhere: boolean) {
    return this.deliver(
      to,
      templates.passwordChanged({
        email: to,
        at,
        everywhere,
        resetUrl: this.link("/forgot-password"),
      }),
    );
  }

  newSignIn(to: string, device: string, at: Date) {
    return this.deliver(
      to,
      templates.newSignIn({ device, at, resetUrl: this.link("/forgot-password") }),
    );
  }

  /** Someone tried to register with an address that already has an account. */
  accountExists(to: string) {
    return this.deliver(
      to,
      templates.accountExists({
        loginUrl: this.link("/login"),
        resetUrl: this.link("/forgot-password"),
      }),
    );
  }

  private link(path: string) {
    return `${this.webUrl.replace(/\/$/, "")}${path}`;
  }

  private async deliver(to: string, email: RenderedEmail): Promise<boolean> {
    if (!this.provider) return false;
    try {
      await this.provider.send({ to, ...email });
      return true;
    } catch (error) {
      this.logger.error({ err: error, subject: email.subject }, "Couldn't send an email");
      return false;
    }
  }
}
