import { z } from "zod";

/** Auth contract shared by apps/api (validation) and apps/web (forms). */

export const PASSWORD_MIN_LENGTH = 10;
/** Bounded so a huge body can't make argon2 hash megabytes. */
export const PASSWORD_MAX_LENGTH = 128;

/** Trimmed and lower-cased before validation, so "Arjun@Example.in " and "arjun@example.in" are one account. */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, "Email address is too long")
  .pipe(z.email("Enter a valid email address"));

export const loginSchema = z.object({
  email: emailSchema,
  // No strength rules on login: only the registration policy applies to new passwords.
  password: z
    .string()
    .min(1, "Enter your password")
    .max(PASSWORD_MAX_LENGTH, "Incorrect email or password"),
  /** true: the session survives a browser restart (30 days); false: it ends with the browser session. */
  rememberMe: z.boolean().default(true),
});

/**
 * The policy for any new password (registration, changing and resetting it). Length only, so
 * passphrases work; the API also refuses passwords known from data breaches. Never trimmed.
 */
export const newPasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH, `Use ${PASSWORD_MAX_LENGTH} characters or fewer`);

export const nameSchema = z
  .string()
  .trim()
  .min(2, "Enter your full name")
  .max(80, "Name must be 80 characters or fewer");

export const registerSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: newPasswordSchema,
  acceptedTerms: z
    .boolean()
    .refine((accepted) => accepted, "Accept the Terms of Service and Privacy Policy to continue"),
});

/** Emailed codes and links: how long they work and how often they can be sent. */
export const VERIFICATION_CODE_MINUTES = 10;
export const VERIFICATION_CODE_ATTEMPTS = 5;
export const RESEND_COOLDOWN_SECONDS = 60;
export const RESET_LINK_MINUTES = 30;

/** A 6-digit emailed code. Spaces are ignored, so a pasted "482 913" works. */
export const otpSchema = z
  .string()
  .max(20, "Enter the 6-digit code")
  .transform((value) => value.replace(/\s/g, ""))
  .pipe(z.string().regex(/^\d{6}$/, "Enter the 6-digit code"));

export const verifyEmailSchema = z.object({ email: emailSchema, otp: otpSchema });

/** Resending a verification code and asking for a reset link: just the address. */
export const emailRequestSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z.object({
  /** From the emailed link (256 random bits, base64url). */
  token: z.string().min(20, "This link isn't complete").max(100, "This link isn't valid"),
  password: newPasswordSchema,
});

export type LoginInput = z.input<typeof loginSchema>;
export type LoginValues = z.output<typeof loginSchema>;
export type RegisterInput = z.input<typeof registerSchema>;
export type RegisterValues = z.output<typeof registerSchema>;
export type VerifyEmailInput = z.input<typeof verifyEmailSchema>;
export type VerifyEmailValues = z.output<typeof verifyEmailSchema>;
export type EmailRequestValues = z.output<typeof emailRequestSchema>;
export type ResetPasswordInput = z.input<typeof resetPasswordSchema>;
export type ResetPasswordValues = z.output<typeof resetPasswordSchema>;

/**
 * Registering and resending a code answer the same way whether or not the address has an account.
 * `sent` is false only when the email couldn't be sent right now (try again).
 */
export interface VerificationSent {
  email: string;
  sent: boolean;
}

/** The signed-in user as the API returns it. Never includes the password hash. */
export interface UserProfile {
  id: string;
  name: string;
  email: string;
  /** A short-lived link to the profile photo; null without one. */
  avatarUrl: string | null;
  /** ISO 8601 */
  createdAt: string;
}

/**
 * Returned by verify-email, login and refresh. The refresh token is never in the body:
 * it travels only in an httpOnly cookie.
 */
export interface AuthSession {
  user: UserProfile;
  accessToken: string;
  /** Access-token lifetime in seconds. */
  expiresIn: number;
  /**
   * "Keep me signed in": the session outlives the browser. The web app keeps data on the device
   * for offline use only for these sessions.
   */
  persistent: boolean;
}
