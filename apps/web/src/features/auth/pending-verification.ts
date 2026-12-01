import { RESEND_COOLDOWN_SECONDS } from "@automate/shared";

/** Per tab: the address waiting for its code and when the last code went out. Never the code. */
const KEY = "automate.pending-verification";

type Pending = { email: string; sentAt: number };

/** Remembers the address so a refresh of /verify-email keeps the flow. */
export function rememberPendingVerification(email: string, sentAt = Date.now()): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ email, sentAt } satisfies Pending));
  } catch {
    // Storage blocked: the screen asks for the email instead.
  }
}

export function pendingVerification(): Pending | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Partial<Pending> | null;
    return typeof value?.email === "string" && typeof value.sentAt === "number"
      ? { email: value.email, sentAt: value.sentAt }
      : null;
  } catch {
    return null;
  }
}

export function forgetPendingVerification(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing was kept.
  }
}

/** When "Resend code" becomes available again. */
export const resendAvailableAt = (sentAt: number) => sentAt + RESEND_COOLDOWN_SECONDS * 1000;
