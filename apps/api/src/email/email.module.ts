import { Global, Logger, Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import type { Env } from "@/config/env.validation";

import { EMAIL_PROVIDER, type EmailProvider } from "./email.provider";
import { EmailService } from "./email.service";
import { LocalEmailProvider } from "./local-email.provider";
import { ResendEmailProvider } from "./resend-email.provider";

/** The configured EmailProvider (EMAIL_PROVIDER); null in production without one. */
@Global()
@Module({
  providers: [
    EmailService,
    {
      provide: EMAIL_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): EmailProvider | null => {
        const provider = config.get("EMAIL_PROVIDER", { infer: true });
        if (provider === "local") {
          const dir = config.get("EMAIL_LOCAL_DIR", { infer: true });
          // Said at startup: a server copied from a development .env would otherwise "send" nothing.
          new Logger(EmailModule.name).warn(
            `EMAIL_PROVIDER=local: emails are written to ${dir}, not sent. Set EMAIL_PROVIDER=resend to deliver them.`,
          );
          return new LocalEmailProvider(dir);
        }
        if (!provider) {
          new Logger(EmailModule.name).warn(
            "No EMAIL_PROVIDER: sign-up and password reset are unavailable until Resend is set up.",
          );
        }
        if (provider === "resend") {
          const name = config.get("EMAIL_FROM_NAME", { infer: true }).replace(/["<>]/g, "");
          return new ResendEmailProvider(
            config.get("RESEND_API_KEY", { infer: true }),
            `${name} <${config.get("EMAIL_FROM_ADDRESS", { infer: true })!}>`,
            config.get("EMAIL_REPLY_TO", { infer: true }),
          );
        }
        return null;
      },
    },
  ],
  exports: [EmailService],
})
export class EmailModule {}
