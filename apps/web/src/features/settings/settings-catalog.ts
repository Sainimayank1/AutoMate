import {
  Bell,
  CalendarClock,
  Car,
  DatabaseBackup,
  Globe,
  Info,
  type LucideIcon,
  Palette,
  Plug,
  RefreshCw,
  ShieldCheck,
  UserRound,
} from "lucide-react";

import { offlineEnabled } from "@/lib/env";

export const SETTINGS_GROUPS = ["You", "App", "Data"] as const;

/** One setting, for search: where it lives on its category's page (`id` is its element's id). */
export interface SettingEntry {
  id: string;
  title: string;
  description: string;
  /** Other words people search with; never user data. */
  keywords?: readonly string[];
}

export interface SettingsCategory {
  /** Its path under /settings. */
  id: string;
  title: string;
  description: string;
  icon: LucideIcon;
  group: (typeof SETTINGS_GROUPS)[number];
  settings: readonly SettingEntry[];
  /** Listed only when this says so (the Sync centre needs offline support built in). */
  available?: () => boolean;
}

/**
 * Settings' categories (docs/settings-redesign-assessment.md §6), in display order: the overview,
 * its search, Ctrl K, the category list beside each page and the page titles all read them here.
 */
export const SETTINGS_CATEGORIES = [
  {
    id: "account",
    title: "Account",
    description: "Profile, photo, email and signing out",
    icon: UserRound,
    group: "You",
    settings: [
      {
        id: "profile",
        title: "Name and photo",
        description: "How you appear in AutoMate",
        keywords: ["profile", "avatar", "picture", "edit"],
      },
      {
        id: "profile",
        title: "Email address",
        description: "Change it with a code sent to the new address",
        keywords: ["change email", "verify", "verified"],
      },
      {
        id: "sign-out",
        title: "Sign out",
        description: "Sign out of AutoMate on this device",
        keywords: ["log out", "logout"],
      },
      {
        id: "delete-account",
        title: "Delete account",
        description: "Your account and everything in it, for good",
        keywords: ["close account", "remove", "erase", "danger"],
      },
    ],
  },
  {
    id: "security",
    title: "Security & devices",
    description: "Password and signed-in devices",
    icon: ShieldCheck,
    group: "You",
    settings: [
      {
        id: "password",
        title: "Password",
        description: "Changing it signs your other devices out",
        keywords: ["change password", "reset"],
      },
      {
        id: "devices",
        title: "Signed-in devices",
        description: "Browsers and phones signed in to your account",
        keywords: ["sessions", "logged in", "phone", "browser", "keep me signed in"],
      },
      {
        id: "sign-out-devices",
        title: "Sign out of other devices",
        description: "Every device but this one, or everywhere",
        keywords: ["sign out everywhere", "log out all", "lost phone"],
      },
    ],
  },
  {
    id: "region",
    title: "Region & units",
    description: "Currency, units, date format and time zone",
    icon: Globe,
    group: "App",
    settings: [
      {
        id: "regional-locale",
        title: "Number format",
        description: "How digits are grouped, such as 1,25,000.00",
        keywords: ["numbers", "lakh", "comma", "decimal", "locale"],
      },
      {
        id: "regional-currency",
        title: "Currency",
        description: "What every amount is in; nothing is converted",
        keywords: ["money", "rupee", "inr", "dollar", "symbol"],
      },
      {
        id: "regional-distanceUnit",
        title: "Distance",
        description: "Kilometres or miles",
        keywords: ["km", "miles", "odometer", "units"],
      },
      {
        id: "regional-volumeUnit",
        title: "Fuel volume",
        description: "Litres or gallons",
        keywords: ["litres", "liters", "gallons", "units"],
      },
      {
        id: "regional-efficiencyUnit",
        title: "Fuel economy",
        description: "km/L, MPG or L/100 km",
        keywords: ["mileage", "kmpl", "mpg", "efficiency", "units"],
      },
      {
        id: "regional-dateFormat",
        title: "Date format",
        description: "DD/MM/YYYY and others",
        keywords: ["dates", "calendar"],
      },
      {
        id: "regional-timeZone",
        title: "Time zone",
        description: "Decides today, quiet hours and the email time",
        keywords: ["ist", "clock", "time"],
      },
      {
        id: "regional-language",
        title: "Language",
        description: "AutoMate is in English",
        keywords: ["english", "hindi", "translation"],
      },
    ],
  },
  {
    id: "appearance",
    title: "Appearance",
    description: "Dark, light or system theme",
    icon: Palette,
    group: "App",
    settings: [
      {
        id: "theme",
        title: "Theme",
        description: "Dark, light or the same as your device",
        keywords: ["dark mode", "light mode", "night", "colours", "colors"],
      },
    ],
  },
  {
    id: "vehicles",
    title: "Vehicles & shortcuts",
    description: "Default vehicle, fill-up locations and quick-add links",
    icon: Car,
    group: "App",
    settings: [
      {
        id: "default-vehicle",
        title: "Default vehicle",
        description: "The vehicle selected when you sign in",
        keywords: ["car", "active vehicle", "first vehicle"],
      },
      {
        id: "fill-up-locations",
        title: "Record fill-up locations",
        description: "Where you are when the fuel form opens, for the Stations map",
        keywords: ["location", "gps", "privacy", "stations", "map", "fuel"],
      },
      {
        id: "quick-add",
        title: "Quick-add links",
        description: "Links that open a new record, for home screen shortcuts",
        keywords: ["shortcuts", "siri", "bookmarks", "home screen"],
      },
    ],
  },
  {
    id: "notifications",
    title: "Notifications",
    description: "What AutoMate reminds you about, push and email",
    icon: Bell,
    group: "App",
    settings: [
      {
        id: "notifications",
        title: "Notifications",
        description: "Off: no reminders at all",
        keywords: ["alerts", "reminders", "mute", "turn off"],
      },
      {
        id: "reminder-documents",
        title: "Document expiry",
        description: "Before RC, insurance, PUC and other papers expire",
        keywords: ["rc", "insurance", "puc", "licence", "license", "renewal"],
      },
      {
        id: "reminder-maintenance",
        title: "Service due",
        description: "By date or km, whichever comes first",
        keywords: ["maintenance", "service", "oil change"],
      },
      {
        id: "reminder-payments",
        title: "Recurring payments & EMIs",
        description: "When a payment is due and when it's overdue",
        keywords: ["loan", "emi", "bills", "subscription"],
      },
      {
        id: "reminder-trips",
        title: "Trip reminders",
        description: "Before a planned trip",
        keywords: ["trips", "travel"],
      },
      {
        id: "reminder-fuel",
        title: "Mileage drops",
        description: "When a full tank's mileage is well below your vehicle's average",
        keywords: ["fuel", "economy", "efficiency"],
      },
      {
        id: "reminder-monthlySummary",
        title: "Monthly summary",
        description: "An in-app summary of last month's running cost",
        keywords: ["report", "monthly", "costs"],
      },
      {
        id: "push",
        title: "Push to this device",
        description: "Reminders here even when AutoMate is closed",
        keywords: ["browser notifications", "permission", "phone"],
      },
      {
        id: "daily-email",
        title: "Daily email",
        description: "One email in the morning when something is new",
        keywords: ["email", "digest", "unsubscribe", "mail"],
      },
      {
        id: "security-emails",
        title: "Security emails",
        description: "Always sent, such as a password change",
        keywords: ["email", "password change", "alerts"],
      },
      {
        id: "quiet-hours",
        title: "Quiet hours",
        description: "No pushes in between; they arrive when it ends",
        keywords: ["do not disturb", "night", "silent", "sleep"],
      },
    ],
  },
  {
    id: "reminders",
    title: "Reminders & calendar",
    description: "Reminder timing and the private calendar feed",
    icon: CalendarClock,
    group: "App",
    settings: [
      {
        id: "reminder-timing",
        title: "Reminder timing",
        description: "How early reminders come, for new records",
        keywords: ["days before", "lead time", "advance", "early", "km before"],
      },
      {
        id: "calendar-feed",
        title: "Calendar feed",
        description: "Due dates in Google Calendar, Outlook or Apple Calendar",
        keywords: ["ics", "subscribe", "google calendar", "outlook", "apple"],
      },
    ],
  },
  {
    id: "apps",
    title: "Connected apps",
    description: "AI apps and scripts that can use your records",
    icon: Plug,
    group: "Data",
    settings: [
      {
        id: "connect",
        title: "Connect an app",
        description: "The server address for Claude and other MCP apps",
        keywords: ["mcp", "ai", "claude", "integration"],
      },
      {
        id: "access",
        title: "What has access",
        description: "Each app's permissions, when it was last used, and removing it",
        keywords: ["revoke", "disconnect", "permissions"],
      },
      {
        id: "credentials",
        title: "Service credentials",
        description: "For your own scripts and servers",
        keywords: ["api key", "automation", "token"],
      },
    ],
  },
  {
    id: "sync",
    title: "Sync centre",
    description: "Offline use, and what's waiting to sync on this device",
    icon: RefreshCw,
    group: "Data",
    available: offlineEnabled,
    settings: [
      {
        id: "sync-status",
        title: "Sync centre",
        description: "Changes waiting on this device, and syncing them now",
        keywords: ["offline", "sync now", "pending", "queue", "internet"],
      },
    ],
  },
  {
    id: "data",
    title: "Data & privacy",
    description: "Backup, export and what's kept where",
    icon: DatabaseBackup,
    group: "Data",
    settings: [
      {
        id: "backup",
        title: "Backup & export",
        description: "Download your records, restore a backup or move a vehicle",
        keywords: ["export", "csv", "download", "restore", "zip", "transfer"],
      },
      {
        id: "kept-where",
        title: "What's kept where",
        description: "On AutoMate's server, and in this browser",
        keywords: ["privacy", "storage", "device", "location", "data"],
      },
      {
        id: "privacy-policy",
        title: "Privacy Policy",
        description: "What personal data is handled, and your rights",
        keywords: ["legal", "data"],
      },
      {
        id: "terms",
        title: "Terms of Service",
        description: "The rules for using AutoMate",
        keywords: ["legal", "conditions"],
      },
    ],
  },
  {
    id: "about",
    title: "About",
    description: "Build and licence",
    icon: Info,
    group: "Data",
    settings: [
      {
        id: "build",
        title: "Build",
        description: "When this copy of AutoMate was built",
        keywords: ["version", "update"],
      },
      {
        id: "licence",
        title: "Licence",
        description: "GNU Affero General Public License v3.0",
        keywords: ["license", "agpl", "open source"],
      },
    ],
  },
] as const satisfies readonly SettingsCategory[];

export type SettingsCategoryId = (typeof SETTINGS_CATEGORIES)[number]["id"];

export const settingsCategory = (id: SettingsCategoryId): SettingsCategory =>
  SETTINGS_CATEGORIES.find((category) => category.id === id)!;

const shown = (category: SettingsCategory) => category.available?.() ?? true;

/** The categories shown on this build, by group. */
export const settingsGroups = () =>
  SETTINGS_GROUPS.map((group) => ({
    group,
    categories: SETTINGS_CATEGORIES.filter(
      (category: SettingsCategory) => category.group === group && shown(category),
    ),
  }));

/** Where a setting is: its category's page, scrolled to it. */
export const settingHref = (category: SettingsCategory, setting: SettingEntry) =>
  `/settings/${category.id}#${setting.id}`;

/**
 * The settings matching every word typed (in a title, description, keyword or the category's
 * title), grouped by category in display order. Only this catalogue is searched, never user data.
 */
export function searchSettings(query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return SETTINGS_CATEGORIES.filter(shown)
    .map((category: SettingsCategory) => ({
      category,
      settings: category.settings.filter((setting) => {
        const text = [
          category.title,
          setting.title,
          setting.description,
          ...(setting.keywords ?? []),
        ]
          .join(" ")
          .toLowerCase();
        return words.every((word) => text.includes(word));
      }),
    }))
    .filter((group) => group.settings.length);
}
