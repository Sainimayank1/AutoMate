import { clockName, wallClock } from "@automate/shared";

import type { TextFormat } from "@/common/format";

import { type Block, render, type RenderedEmail } from "./layout";

export type { RenderedEmail } from "./layout";

/**
 * "01/12/2026, 09:30 IST": the account's date order, the 24-hour time on its clock and the zone
 * ("IST", "GMT-5"), so a security notice is never misread as another time.
 */
export function formatAt(at: Date, { formatter, regional: { timeZone } }: TextFormat) {
  const zone = new Intl.DateTimeFormat("en-IN", { timeZone, timeZoneName: "short" })
    .formatToParts(at)
    .find((part) => part.type === "timeZoneName")!.value;
  return `${formatter.date(at)}, ${wallClock(at, timeZone).time} ${zone}`;
}

const codeBlocks = (code: string, minutes: number, resend: string): Block[] => [
  { kind: "code", code },
  { kind: "text", text: `It expires in ${minutes} minutes. Need another? ${resend}` },
];

export interface VehicleInvitationEmail {
  inviter: string;
  vehicle: string;
  role: string;
  days: number;
  link: string;
}

/** Every email AutoMate sends; wording follows the Stitch designs and the brand voice. */
export const templates = {
  verificationCode: ({ code, minutes }: { code: string; minutes: number }) =>
    render(
      "Verify your email to get started with AutoMate",
      `Your verification code is ${code}. It expires in ${minutes} minutes.`,
      [
        { kind: "heading", text: "Verify your email" },
        { kind: "text", text: "Use this code to finish creating your AutoMate account." },
        ...codeBlocks(code, minutes, "Choose Resend code on the sign-up screen."),
        { kind: "divider" },
        {
          kind: "text",
          small: true,
          text: "Didn't sign up? Ignore this email: no account is created without the code.",
        },
      ],
    ),

  emailChangeCode: ({ code, minutes }: { code: string; minutes: number }) =>
    render(
      "Confirm your new email for AutoMate",
      `Your confirmation code is ${code}. It expires in ${minutes} minutes.`,
      [
        { kind: "heading", text: "Confirm your new email" },
        { kind: "text", text: "Use this code in AutoMate to make this your sign-in email." },
        ...codeBlocks(code, minutes, "Ask for a new code in Settings."),
        { kind: "divider" },
        {
          kind: "text",
          small: true,
          text: "Didn't ask for this? Ignore this email: no account's email changes without the code.",
        },
      ],
    ),

  passwordReset: ({ email, link, minutes }: { email: string; link: string; minutes: number }) =>
    render("Reset your AutoMate password", `Set a new password within ${minutes} minutes.`, [
      { kind: "heading", text: "Reset your password" },
      { kind: "text", text: `Someone asked to reset the password for ${email}.` },
      { kind: "button", label: "Set a new password", url: link },
      { kind: "text", text: `The link works once, within ${minutes} minutes.` },
      { kind: "text", small: true, text: "Button not working? Paste this link into your browser:" },
      { kind: "url", url: link },
      { kind: "divider" },
      {
        kind: "text",
        small: true,
        text: "Didn't ask for this? Ignore this email: your password stays the same.",
      },
    ]),

  vehicleInvitation: ({ inviter, vehicle, role, days, link }: VehicleInvitationEmail) =>
    render(`${inviter} shared a vehicle with you`, `Join ${vehicle} on AutoMate as ${role}.`, [
      { kind: "heading", text: `Join ${vehicle}` },
      { kind: "text", text: `${inviter} invited you to share this vehicle's records on AutoMate.` },
      {
        kind: "details",
        rows: [
          ["Vehicle", vehicle],
          ["Your role", role],
        ],
      },
      { kind: "button", label: "See the invitation", url: link },
      {
        kind: "text",
        text: `Sign in, or create an account, with this email address. The invitation is open for ${days} days.`,
      },
      { kind: "text", small: true, text: "Button not working? Paste this link into your browser:" },
      { kind: "url", url: link },
      { kind: "divider" },
      {
        kind: "text",
        small: true,
        text: "Don't know them? Ignore this email: nothing is shared until you accept.",
      },
    ]),

  passwordChanged: ({
    email,
    at,
    text,
    everywhere,
    resetUrl,
  }: {
    email: string;
    at: Date;
    /** The account's formats and time zone, for when it happened. */
    text: TextFormat;
    /** A reset signs every device out; a change keeps the one it was made on. */
    everywhere: boolean;
    resetUrl: string;
  }) =>
    render("Your AutoMate password was changed", `The password for ${email} was changed.`, [
      { kind: "heading", text: "Your password was changed" },
      { kind: "text", text: `The password for ${email} was changed.` },
      {
        kind: "details",
        rows: [
          ["When", formatAt(at, text)],
          ["Devices", everywhere ? "Signed out everywhere" : "Signed out everywhere else"],
        ],
      },
      { kind: "text", text: "If this was you, there's nothing to do." },
      { kind: "divider" },
      {
        kind: "text",
        text: "Wasn't you? Reset your password now, then check your signed-in devices in Settings.",
      },
      { kind: "button", label: "Reset password", url: resetUrl },
    ]),

  newSignIn: ({
    device,
    at,
    text,
    resetUrl,
  }: {
    device: string;
    at: Date;
    text: TextFormat;
    resetUrl: string;
  }) =>
    render("New sign-in to your AutoMate account", `${device}, ${formatAt(at, text)}.`, [
      { kind: "heading", text: "New sign-in to your account" },
      { kind: "text", text: "Your account was signed in to on a device it isn't signed in on." },
      {
        kind: "details",
        rows: [
          ["When", formatAt(at, text)],
          ["Device", device],
        ],
      },
      { kind: "text", text: "If this was you, there's nothing to do." },
      { kind: "divider" },
      {
        kind: "text",
        text: "Wasn't you? Reset your password now: that signs every device out.",
      },
      { kind: "button", label: "Reset password", url: resetUrl },
    ]),

  emailChanged: ({ newEmail, at, text }: { newEmail: string; at: Date; text: TextFormat }) =>
    render("Your AutoMate email was changed", `Your account now signs in with ${newEmail}.`, [
      { kind: "heading", text: "Your email was changed" },
      { kind: "text", text: "Your AutoMate account no longer signs in with this address." },
      {
        kind: "details",
        rows: [
          ["When", formatAt(at, text)],
          ["New email", newEmail],
        ],
      },
      { kind: "text", text: "If this was you, there's nothing to do." },
      { kind: "divider" },
      {
        kind: "text",
        text: "Wasn't you? Someone who knows your password made this change. Reply to this email and we'll help you get your account back.",
      },
    ]),

  welcome: ({ appUrl }: { appUrl: string }) =>
    render("Welcome to AutoMate", "Your email is verified and your account is ready.", [
      { kind: "heading", text: "Welcome to AutoMate" },
      { kind: "text", text: "Your email is verified and your account is ready." },
      {
        kind: "list",
        items: [
          "Log fill-ups and see real mileage from full tanks",
          "Get reminders before services and renewals are due",
          "See what your car really costs to own",
        ],
      },
      { kind: "button", label: "Open AutoMate", url: appUrl },
    ]),

  accountExists: ({ loginUrl, resetUrl }: { loginUrl: string; resetUrl: string }) =>
    render("You already have an AutoMate account", "Log in instead, or reset your password.", [
      { kind: "heading", text: "You already have an account" },
      {
        kind: "text",
        text: "Someone tried to create an AutoMate account with this email, but it already has one.",
      },
      { kind: "button", label: "Log in", url: loginUrl },
      { kind: "text", small: true, text: "Forgot your password? Reset it here:" },
      { kind: "url", url: resetUrl },
      { kind: "divider" },
      {
        kind: "text",
        small: true,
        text: "Didn't try to sign up? Ignore this email: nothing has changed.",
      },
    ]),

  /** The daily reminder email: new HIGH and MEDIUM notifications, grouped by vehicle. */
  reminderDigest: ({
    items,
    more,
    timeZone,
    appUrl,
    settingsUrl,
    unsubscribeUrl,
  }: ReminderDigest) => {
    const count = items.length + more;
    const urgent = items.filter((item) => item.urgent).length;
    const groups = new Map<string, DigestItem[]>();
    for (const item of items) {
      const key = item.vehicle ?? "General";
      groups.set(key, [...(groups.get(key) ?? []), item]);
    }
    const titled = groups.size > 1 || !groups.has("General");
    return render(
      count === 1 ? "1 reminder needs your attention" : `${count} reminders need your attention`,
      items[0]?.title ?? "Your daily vehicle reminders",
      [
        { kind: "heading", text: "Your daily vehicle reminders" },
        {
          kind: "text",
          text: `${count === 1 ? "1 new reminder" : `${count} new reminders`} in AutoMate${urgent ? `, ${urgent} urgent` : ""}.`,
        },
        ...[...groups].map(([vehicle, list]): Block => ({
          kind: "items",
          title: titled ? vehicle : undefined,
          items: list.map((item) => ({
            label: item.title,
            detail: item.urgent ? `Urgent · ${item.category}` : item.category,
            url: item.url,
            urgent: item.urgent,
          })),
        })),
        ...(more ? [{ kind: "text", text: `And ${more} more in AutoMate.` } satisfies Block] : []),
        { kind: "button", label: "Open AutoMate", url: appUrl },
      ],
      {
        text: `You're getting this because you turned on daily reminder emails in AutoMate. It comes at most once a day, around 8:00 AM ${clockName(timeZone)}, and only when something new needs attention.`,
        links: [
          { label: "Manage in Settings", url: settingsUrl },
          { label: "Unsubscribe", url: unsubscribeUrl },
        ],
      },
    );
  },
} satisfies Record<string, (input: never) => RenderedEmail>;

export interface DigestItem {
  title: string;
  /** "Hyundai Creta"; null when it isn't about one vehicle. */
  vehicle: string | null;
  urgent: boolean;
  /** "Documents", "Maintenance"… */
  category: string;
  url: string;
}

export interface ReminderDigest {
  items: DigestItem[];
  /** Left out of this email (it lists at most DIGEST_LIMIT). */
  more: number;
  /** The account's IANA zone: the email comes around 8:00 AM on its clock. */
  timeZone: string;
  appUrl: string;
  settingsUrl: string;
  unsubscribeUrl: string;
}
