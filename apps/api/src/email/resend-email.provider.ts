import type { EmailMessage, EmailProvider } from "./email.provider";

const RESEND_URL = "https://api.resend.com/emails";
const TIMEOUT_MS = 10_000;

/** Resend's REST API (https://resend.com/docs/api-reference/emails/send-email), no SDK needed. */
export class ResendEmailProvider implements EmailProvider {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly replyTo?: string,
  ) {}

  async send({ to, subject, html, text, headers }: EmailMessage): Promise<void> {
    const response = await fetch(RESEND_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: this.from,
        to: [to],
        subject,
        html,
        text,
        ...(this.replyTo && { reply_to: this.replyTo }),
        ...(headers && { headers }),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      // Resend's error body names the problem (e.g. an unverified domain); it never echoes the key.
      const detail = (await response.text().catch(() => "")).slice(0, 300);
      throw new Error(`Resend answered HTTP ${response.status}: ${detail}`);
    }
  }
}
