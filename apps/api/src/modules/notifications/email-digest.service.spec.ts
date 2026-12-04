import { describe, expect, it } from "vitest";

import { digestDay } from "./email-digest.service";

describe("digestDay", () => {
  it("opens at 8:00 AM on the account's clock and stays open until midnight", () => {
    const india = "Asia/Kolkata";
    expect(digestDay(new Date("2026-12-03T02:29:00Z"), india)).toBeNull(); // 07:59 IST
    expect(digestDay(new Date("2026-12-03T02:30:00Z"), india)).toBe("2026-12-03"); // 08:00 IST
    expect(digestDay(new Date("2026-12-03T18:29:00Z"), india)).toBe("2026-12-03"); // 23:59 IST
    expect(digestDay(new Date("2026-12-03T18:30:00Z"), india)).toBeNull(); // 00:00 IST
  });

  it("is open for the :31 UTC run that lands at 8:01 India time", () => {
    expect(digestDay(new Date("2026-12-03T02:31:00Z"), "Asia/Kolkata")).toBe("2026-12-03");
    expect(digestDay(new Date("2026-12-03T01:31:00Z"), "Asia/Kolkata")).toBeNull();
  });

  it("follows another zone, daylight saving included", () => {
    // New York: 8 AM is 13:00 UTC in winter (EST) and 12:00 UTC in summer (EDT).
    expect(digestDay(new Date("2026-12-03T12:31:00Z"), "America/New_York")).toBeNull();
    expect(digestDay(new Date("2026-12-03T13:31:00Z"), "America/New_York")).toBe("2026-12-03");
    expect(digestDay(new Date("2026-07-03T12:31:00Z"), "America/New_York")).toBe("2026-07-03");
    // Still the 3rd in New York at 02:31 UTC on the 4th.
    expect(digestDay(new Date("2026-12-04T02:31:00Z"), "America/New_York")).toBe("2026-12-03");
  });
});
