import { z } from "zod";

import {
  emailSchema,
  nameSchema,
  newPasswordSchema,
  otpSchema,
  PASSWORD_MAX_LENGTH,
} from "../auth/auth.schema.js";
import { type RegionalPreferences, regionalPreferencesSchema } from "./regional.schema.js";

/**
 * Settings & personalisation (M11, docs/architecture/settings.md): the profile, preferences that
 * follow the user across devices, reminder switches (Notifications reads them) and security.
 */

const currentPassword = z
  .string()
  .min(1, "Enter your current password")
  .max(PASSWORD_MAX_LENGTH, "That password isn't right");

/** The name. The email changes through changeEmailSchema, with a code sent to the new address. */
export const updateProfileSchema = z.object({ name: nameSchema.optional() });
export type UpdateProfileValues = z.output<typeof updateProfileSchema>;

/** Changing the email (the sign-in name) needs the current password, then a code from the new inbox. */
export const changeEmailSchema = z.object({ email: emailSchema, currentPassword });
export type ChangeEmailInput = z.input<typeof changeEmailSchema>;
export type ChangeEmailValues = z.output<typeof changeEmailSchema>;

export const confirmEmailChangeSchema = z.object({ otp: otpSchema });
export type ConfirmEmailChangeInput = z.input<typeof confirmEmailChangeSchema>;
export type ConfirmEmailChangeValues = z.output<typeof confirmEmailChangeSchema>;

export const changePasswordSchema = z.object({
  currentPassword,
  newPassword: newPasswordSchema,
});
export type ChangePasswordValues = z.output<typeof changePasswordSchema>;

/** Deleting the account is for good: the password, and the word typed out. */
export const deleteAccountSchema = z.object({
  password: currentPassword,
  confirm: z.literal("DELETE", { error: "Type DELETE to confirm" }),
});
export type DeleteAccountValues = z.output<typeof deleteAccountSchema>;

/** A profile photo: JPEG, PNG or WebP up to 5 MB, straight to storage like documents. */
export const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
export const createAvatarUploadSchema = z.object({
  contentType: z.enum(AVATAR_TYPES, { error: "Use a JPEG, PNG or WebP photo" }),
  size: z
    .number()
    .int()
    .min(1, "The photo is empty")
    .max(MAX_AVATAR_BYTES, "Use a photo of 5 MB or less"),
});
export type CreateAvatarUploadValues = z.output<typeof createAvatarUploadSchema>;

export const ThemePreference = { DARK: "DARK", LIGHT: "LIGHT", SYSTEM: "SYSTEM" } as const;
export type ThemePreference = (typeof ThemePreference)[keyof typeof ThemePreference];

export interface NotificationPreferences {
  /** Off: no reminders at all, whatever the switches below say. */
  enabled: boolean;
  documents: boolean;
  maintenance: boolean;
  payments: boolean;
  trips: boolean;
  /** A full tank's mileage well below the vehicle's average. */
  fuel: boolean;
  monthlySummary: boolean;
  /** The daily reminder email (EMAIL_DIGEST_TIME on the account's clock). Off until the user turns it on. */
  email: boolean;
}

/** When the daily reminder email goes out (India time). */
export const EMAIL_DIGEST_TIME = "08:00";

const clock = z
  .string({ error: "Use HH:MM, e.g. 22:00" })
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM, e.g. 22:00");

/** No pushes between `start` and `end` (India time; may cross midnight). */
export interface QuietHours {
  start: string;
  end: string;
}

/**
 * Reminder timing defaults: reminder days for new documents, the "due soon" lead for schedules
 * that don't set their own, and reminder days for new recurring payments and loan EMIs.
 */
export interface ReminderTiming {
  documentDays: number[];
  serviceLeadDays: number;
  serviceLeadKm: number;
  paymentDays: number;
}
export const DEFAULT_REMINDER_TIMING: ReminderTiming = {
  documentDays: [30, 7, 1],
  serviceLeadDays: 30,
  serviceLeadKm: 1000,
  paymentDays: 3,
};
const wholeDays = (max: number) =>
  z.coerce
    .number({ error: "Enter a number of days" })
    .int("Use whole days")
    .min(0, `Use 0 to ${max} days`)
    .max(max, `Use 0 to ${max} days`);

export const updatePreferencesSchema = z.object({
  reminderTiming: z
    .object({
      documentDays: z
        .array(wholeDays(365))
        .min(1, "Choose at least one reminder")
        .max(5, "Choose up to 5 reminders"),
      serviceLeadDays: wholeDays(365),
      serviceLeadKm: z.coerce
        .number({ error: "Enter a distance, e.g. 1000" })
        .int("Enter a distance, e.g. 1000")
        .min(0, "Enter a distance, e.g. 1000")
        .max(50_000, "Enter a shorter distance"),
      paymentDays: wholeDays(60),
    })
    .partial()
    .optional(),
  theme: z.enum(ThemePreference).optional(),
  /** null: no quiet hours. */
  quietHours: z
    .object({ start: clock, end: clock })
    .refine((value) => value.start !== value.end, {
      path: ["end"],
      message: "Choose an end different from the start",
    })
    .nullable()
    .optional(),
  defaultVehicleId: z.uuid("Choose a vehicle").nullable().optional(),
  fuelLocation: z.boolean().optional(),
  /** Only the fields sent change. */
  regional: regionalPreferencesSchema.partial().optional(),
  notifications: z
    .object({
      enabled: z.boolean(),
      documents: z.boolean(),
      maintenance: z.boolean(),
      payments: z.boolean(),
      trips: z.boolean(),
      fuel: z.boolean(),
      monthlySummary: z.boolean(),
      email: z.boolean(),
    })
    .partial()
    .optional(),
});
export type UpdatePreferencesValues = z.output<typeof updatePreferencesSchema>;

export interface UserPreferences {
  theme: ThemePreference;
  /** Opened first on sign-in; null: the first vehicle. */
  defaultVehicleId: string | null;
  /** The fuel form records the device's position when it opens; off, only when the user asks. */
  fuelLocation: boolean;
  notifications: NotificationPreferences;
  regional: RegionalPreferences;
  quietHours: QuietHours | null;
  reminderTiming: ReminderTiming;
  calendarFeed: CalendarFeedStatus;
  /** When the last daily reminder email went out; null: none yet. */
  emailLastSentAt: string | null;
}

/** The private calendar feed. Its link is shown only when it's made: the server keeps a hash. */
export interface CalendarFeedStatus {
  enabled: boolean;
  createdAt: string | null;
  /** Last fetched by a calendar app (to the hour). */
  lastAccessedAt: string | null;
}

/** A new calendar feed link: the token is shown this once. */
export interface CalendarFeedLink {
  token: string;
  createdAt: string;
}

/** The feed's path under the API base URL. */
export const calendarFeedPath = (token: string) => `/calendar/${token}.ics`;

export interface SessionInfo {
  id: string;
  /** "Chrome on Windows", from the user agent; "Unknown device" without one. */
  device: string;
  createdAt: string;
  lastUsedAt: string;
  /** "Keep me signed in". */
  persistent: boolean;
  /** The device this request came from. */
  current: boolean;
}

/** Whether `time` ("HH:MM", India time) falls in quiet hours (start included, end not). */
export function inQuietHours(quiet: QuietHours | null, time: string): boolean {
  if (!quiet) return false;
  const { start, end } = quiet;
  return start < end ? time >= start && time < end : time >= start || time < end;
}
