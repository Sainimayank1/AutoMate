/**
 * Calendar days and wall-clock times in an account's time zone (IANA, e.g. "Asia/Kolkata"),
 * through `Intl`: daylight saving included, no time zone data of our own.
 */

const clocks = new Map<string, Intl.DateTimeFormat>();
function clock(timeZone: string) {
  let format = clocks.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    clocks.set(timeZone, format);
  }
  return format;
}

export interface WallClock {
  /** "2026-11-27" */
  date: string;
  /** "21:30" */
  time: string;
  hour: number;
  minute: number;
}

/** What a clock in the zone shows at `instant`. */
export function wallClock(instant: Date, timeZone: string): WallClock {
  const parts = Object.fromEntries(
    clock(timeZone)
      .formatToParts(instant)
      .map((part) => [part.type, part.value]),
  ) as Record<"year" | "month" | "day" | "hour" | "minute", string>;
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

/** "India time", "New York time": a zone's clock in prose ("around 8:00 AM India time"). */
export const clockName = (timeZone: string) =>
  timeZone === "Asia/Kolkata"
    ? "India time"
    : `${timeZone.split("/").pop()!.replaceAll("_", " ")} time`;

/** Today's date in the zone, "YYYY-MM-DD". */
export const todayIn = (timeZone: string, now: Date = new Date()) => wallClock(now, timeZone).date;

/** The latest calendar date anywhere (UTC+14): "not in the future" for any account. */
export const latestToday = (now: Date = new Date()) => todayIn("Pacific/Kiritimati", now);

/** How far the zone's clock is ahead of UTC at `instant` (ms, to the minute). */
function offsetAt(instant: number, timeZone: string) {
  const { date, time } = wallClock(new Date(instant), timeZone);
  return Date.parse(`${date}T${time}:00Z`) - (instant - (instant % 60_000));
}

/**
 * The instant a clock in the zone shows `date` at `time` ("HH:MM", midnight by default). A time
 * skipped by a daylight-saving jump moves on by the jump; a repeated one is its first occurrence.
 */
export function zonedInstant(date: string, timeZone: string, time = "00:00"): Date {
  const local = Date.parse(`${date}T${time}:00Z`);
  const first = offsetAt(local, timeZone);
  let guess = local - first;
  const second = offsetAt(guess, timeZone);
  if (second === first) return new Date(guess);
  guess -= second - first;
  const third = offsetAt(guess, timeZone);
  if (third === second) return new Date(guess);
  // In the hour a jump skips: as if the clock hadn't moved yet.
  return new Date(local - Math.min(second, third));
}
