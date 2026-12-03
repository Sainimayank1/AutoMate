import { describe, expect, it } from "vitest";

import { type CalendarEvent, escapeText, fold, icsDate, toIcs } from "./ics";

const STAMP = new Date("2026-12-03T08:30:00.123Z");
const event = (overrides: Partial<CalendarEvent> = {}): CalendarEvent => ({
  uid: "a@automate",
  summary: "Insurance expires · Hyundai Creta",
  start: "2027-01-15",
  stamp: STAMP,
  ...overrides,
});
const lines = (ics: string) => ics.split("\r\n");

describe("toIcs", () => {
  it("writes a valid empty calendar", () => {
    const ics = toIcs([], "AutoMate");
    expect(lines(ics)).toEqual([
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//AutoMate//Calendar feed//EN",
      "CALSCALE:GREGORIAN",
      "X-WR-CALNAME:AutoMate",
      "REFRESH-INTERVAL;VALUE=DURATION:PT6H",
      "X-PUBLISHED-TTL:PT6H",
      "END:VCALENDAR",
      "",
    ]);
  });

  it("writes an all-day event with an exclusive end, a UTC stamp and CRLF endings", () => {
    const ics = toIcs([event({ description: "Renew it", url: "https://app.example.in/x" })], "A");
    expect(ics).not.toMatch(/[^\r]\n/);
    expect(lines(ics)).toEqual(
      expect.arrayContaining([
        "BEGIN:VEVENT",
        "UID:a@automate",
        "DTSTAMP:20261203T083000Z",
        "DTSTART;VALUE=DATE:20270115",
        "DTEND;VALUE=DATE:20270116",
        "SUMMARY:Insurance expires · Hyundai Creta",
        "DESCRIPTION:Renew it",
        "URL:https://app.example.in/x",
        "END:VEVENT",
      ]),
    );
  });

  it("keeps date-only values on their day across month and year ends", () => {
    const ics = toIcs(
      [event({ start: "2026-12-31" }), event({ uid: "b", start: "2028-02-28" })],
      "A",
    );
    expect(ics).toContain("DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101");
    expect(ics).toContain("DTSTART;VALUE=DATE:20280228\r\nDTEND;VALUE=DATE:20280229");
  });

  it("spans multi-day events to the day after the last day", () => {
    const ics = toIcs([event({ start: "2027-03-01", end: "2027-03-04" })], "A");
    expect(ics).toContain("DTSTART;VALUE=DATE:20270301\r\nDTEND;VALUE=DATE:20270305");
  });

  it("leaves out events with a missing or impossible date", () => {
    const ics = toIcs(
      [
        event({ start: "" }),
        event({ uid: "b", start: "2027-02-30" }),
        event({ uid: "c", start: "15/01/2027" }),
      ],
      "A",
    );
    expect(ics).not.toContain("BEGIN:VEVENT");
  });

  it("writes each UID once and sorts by date, then summary", () => {
    const ics = toIcs(
      [
        event({ uid: "z", start: "2027-05-01", summary: "Later" }),
        event({ uid: "y", start: "2027-01-01", summary: "B" }),
        event({ uid: "x", start: "2027-01-01", summary: "A" }),
        event({ uid: "x", start: "2027-01-01", summary: "A again" }),
      ],
      "A",
    );
    const uids = lines(ics).filter((line) => line.startsWith("UID:"));
    expect(uids).toEqual(["UID:x", "UID:y", "UID:z"]);
  });

  it("is the same bytes for the same events", () => {
    const events = [event(), event({ uid: "b", start: "2027-02-01" })];
    expect(toIcs(events, "A")).toBe(toIcs([...events].reverse(), "A"));
  });
});

describe("escapeText", () => {
  it("escapes backslashes, semicolons, commas and newlines", () => {
    expect(escapeText("a\\b;c,d\ne\r\nf")).toBe("a\\\\b\\;c\\,d\\ne\\nf");
  });
});

describe("fold", () => {
  it("leaves lines of 75 octets alone", () => {
    expect(fold("x".repeat(75))).toBe("x".repeat(75));
  });

  it("folds at 75 octets, continuation lines starting with a space", () => {
    const folded = fold("x".repeat(200));
    const parts = folded.split("\r\n");
    expect(parts[0]).toHaveLength(75);
    expect(
      parts.slice(1).every((part) => part.startsWith(" ") && Buffer.byteLength(part) <= 75),
    ).toBe(true);
    expect(parts.map((part, index) => (index ? part.slice(1) : part)).join("")).toBe(
      "x".repeat(200),
    );
  });

  it("never splits a multi-byte character", () => {
    const text = `SUMMARY:${"₹".repeat(40)}${"🚗".repeat(10)}`;
    const parts = fold(text).split("\r\n");
    for (const part of parts) expect(Buffer.byteLength(part)).toBeLessThanOrEqual(75);
    expect(parts.map((part, index) => (index ? part.slice(1) : part)).join("")).toBe(text);
    expect(parts.join("")).not.toContain("�");
  });
});

describe("icsDate", () => {
  it("accepts real dates only", () => {
    expect(icsDate("2027-01-15")).toBe("20270115");
    expect(icsDate("2028-02-29")).toBe("20280229");
    expect(icsDate("2027-02-29")).toBeNull();
    expect(icsDate("2027-13-01")).toBeNull();
    expect(icsDate("")).toBeNull();
  });
});
