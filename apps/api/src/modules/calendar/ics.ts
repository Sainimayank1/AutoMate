import { addDays } from "@automate/shared";

/**
 * A minimal RFC 5545 writer for the calendar feed: all-day events only, so no time zones and no
 * recurrence (repeating items come in as their own dated events from the modules that know them).
 */
export interface CalendarEvent {
  /** Stable across refreshes, so an edited item moves instead of being added twice. */
  uid: string;
  summary: string;
  description?: string;
  /** First day, YYYY-MM-DD (a calendar date, never shifted through a time zone). */
  start: string;
  /** Last day (inclusive), YYYY-MM-DD; the start when it's a one-day event. */
  end?: string;
  url?: string;
  /** When the source last changed (DTSTAMP). */
  stamp: Date;
}

const CRLF = "\r\n";
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** TEXT values: backslash, semicolon, comma and newlines are escaped (RFC 5545 §3.3.11). */
export const escapeText = (value: string) =>
  value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");

/**
 * Folds a content line at 75 octets (§3.1): each continuation starts with a space, which counts
 * towards its 75. Iterating code points keeps multi-byte UTF-8 characters whole.
 */
export function fold(line: string): string {
  const parts: string[] = [];
  let current = "";
  let octets = 0;
  let limit = 75;
  for (const char of line) {
    const size = Buffer.byteLength(char, "utf8");
    if (octets + size > limit) {
      parts.push(current);
      current = "";
      octets = 0;
      limit = 74;
    }
    current += char;
    octets += size;
  }
  parts.push(current);
  return parts.join(`${CRLF} `);
}

/** "2027-01-15" → "20270115"; null for anything that isn't a real date. */
export function icsDate(date: string): string | null {
  const match = DATE.exec(date);
  if (!match) return null;
  const [, year, month, day] = match;
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return null;
  return `${year}${month}${day}`;
}

/** "2026-12-03T08:30:00.123Z" → "20261203T083000Z" (UTC, as DTSTAMP requires). */
const icsStamp = (at: Date) =>
  at
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");

/**
 * The whole calendar. Events with a missing or impossible date are left out, duplicates (same
 * UID) appear once, and the order is fixed (date, then summary, then UID) so the bytes only change
 * when the data does.
 */
export function toIcs(events: CalendarEvent[], name: string): string {
  const unique = new Map<string, { event: CalendarEvent; start: string; end: string }>();
  for (const event of events) {
    const start = icsDate(event.start);
    if (!start || unique.has(event.uid)) continue;
    const last =
      event.end && icsDate(event.end) && event.end > event.start ? event.end : event.start;
    // All-day DTEND is exclusive: the day after the last day.
    unique.set(event.uid, { event, start, end: icsDate(addDays(last, 1))! });
  }
  const sorted = [...unique.values()].sort(
    (a, b) =>
      a.start.localeCompare(b.start) ||
      a.event.summary.localeCompare(b.event.summary) ||
      a.event.uid.localeCompare(b.event.uid),
  );
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//AutoMate//Calendar feed//EN",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${escapeText(name)}`,
    // Hints only: Apple and Outlook may honour them, Google refreshes on its own schedule.
    "REFRESH-INTERVAL;VALUE=DURATION:PT6H",
    "X-PUBLISHED-TTL:PT6H",
  ];
  for (const { event, start, end } of sorted) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${event.uid}`,
      `DTSTAMP:${icsStamp(event.stamp)}`,
      `DTSTART;VALUE=DATE:${start}`,
      `DTEND;VALUE=DATE:${end}`,
      `SUMMARY:${escapeText(event.summary)}`,
    );
    if (event.description) lines.push(`DESCRIPTION:${escapeText(event.description)}`);
    if (event.url) lines.push(`URL:${event.url}`);
    lines.push("TRANSP:TRANSPARENT", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join(CRLF) + CRLF;
}
