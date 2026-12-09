import { ThemePreference } from "@automate/shared";
import type { ApiResponseSchemaHost } from "@nestjs/swagger";

type Schema = ApiResponseSchemaHost["schema"];
const flag: Schema = { type: "boolean" };

export const PREFERENCES_SCHEMA: Schema = {
  type: "object",
  properties: {
    theme: { type: "string", enum: Object.values(ThemePreference) },
    defaultVehicleId: { type: "string", format: "uuid", nullable: true },
    fuelLocation: { type: "boolean", example: true },
    notifications: {
      type: "object",
      properties: {
        enabled: flag,
        documents: flag,
        maintenance: flag,
        payments: flag,
        trips: flag,
        fuel: flag,
        monthlySummary: flag,
        email: {
          type: "boolean",
          description: "The daily reminder email (around 8:00 AM in the account's time zone)",
        },
      },
    },
    regional: {
      type: "object",
      description:
        "How values are shown and typed; stored values never change with it (India until changed)",
      properties: {
        locale: { type: "string", example: "en-IN" },
        currency: { type: "string", example: "INR" },
        distanceUnit: { type: "string", enum: ["KM", "MI"] },
        volumeUnit: { type: "string", enum: ["L", "US_GAL", "IMP_GAL"] },
        efficiencyUnit: { type: "string", enum: ["KM_PER_L", "MPG_US", "MPG_UK", "L_PER_100KM"] },
        dateFormat: { type: "string", enum: ["DMY", "MDY", "YMD"] },
        timeZone: { type: "string", example: "Asia/Kolkata" },
      },
    },
    calendarFeed: {
      type: "object",
      description: "The private calendar feed; its link is only shown when it's made",
      properties: {
        enabled: flag,
        createdAt: { type: "string", format: "date-time", nullable: true },
        lastAccessedAt: { type: "string", format: "date-time", nullable: true },
      },
    },
    emailLastSentAt: { type: "string", format: "date-time", nullable: true },
  },
};

export const SESSION_SCHEMA: Schema = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    device: { type: "string", example: "Chrome on Windows" },
    createdAt: { type: "string", format: "date-time" },
    lastUsedAt: { type: "string", format: "date-time" },
    persistent: flag,
    current: flag,
  },
};
