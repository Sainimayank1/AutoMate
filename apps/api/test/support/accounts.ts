import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import type { RegisterValues } from "@automate/shared";
import type { INestApplication } from "@nestjs/common";

import { mailFileName } from "@/email/local-email.provider";
import { AuthService, type ClientInfo, type IssuedSession } from "@/modules/auth/auth.service";

/** The local provider's folder for this test run (set in setup-env.ts). */
const MAIL_DIR = () => process.env.EMAIL_LOCAL_DIR!;

/** The newest email sent to `to`, as written by the local provider: subject, plain text, headers. */
export async function lastEmail(
  to: string,
): Promise<{ subject: string; text: string; head: string }> {
  const suffix = `-${mailFileName(to)}.txt`;
  const files = (await readdir(MAIL_DIR()).catch(() => [] as string[]))
    .filter((name) => name.endsWith(suffix))
    .sort();
  const last = files.at(-1);
  if (!last) throw new Error(`No email to ${to}`);
  const raw = await readFile(join(MAIL_DIR(), last), "utf8");
  const [head = "", ...body] = raw.split("\n\n");
  return { subject: /^Subject: (.*)$/m.exec(head)?.[1] ?? "", text: body.join("\n\n"), head };
}

/** How many emails went to `to`. */
export async function emailCount(to: string): Promise<number> {
  const suffix = `-${mailFileName(to)}.txt`;
  return (await readdir(MAIL_DIR()).catch(() => [] as string[])).filter((name) =>
    name.endsWith(suffix),
  ).length;
}

/** The 6-digit code in the newest email to `to`. */
export async function lastCode(to: string): Promise<string> {
  const code = /\b(\d{6})\b/.exec((await lastEmail(to)).text)?.[1];
  if (!code) throw new Error(`No code in the last email to ${to}`);
  return code;
}

/** Registers and verifies through the real flow (code read from the outbox): a signed-in account. */
export async function signUp(
  app: INestApplication,
  values: RegisterValues,
  client: ClientInfo = {},
): Promise<IssuedSession> {
  const auth = app.get(AuthService);
  await auth.register(values);
  return auth.verifyEmail({ email: values.email, otp: await lastCode(values.email) }, client);
}
