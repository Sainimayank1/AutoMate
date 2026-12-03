/** One message, with an HTML body and the same content as plain text. */
export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Extra headers, e.g. List-Unsubscribe on the reminder email. */
  headers?: Record<string, string>;
}

/**
 * Sends transactional email. `ResendEmailProvider` sends through Resend; `LocalEmailProvider`
 * writes files for development and tests. Auth code only sees `EmailService`, so the provider can
 * change without touching it. Design notes: docs/architecture/authentication.md.
 */
export interface EmailProvider {
  /** Rejects when the message couldn't be handed over. */
  send(message: EmailMessage): Promise<void>;
}

export const EMAIL_PROVIDER = Symbol("EMAIL_PROVIDER");
