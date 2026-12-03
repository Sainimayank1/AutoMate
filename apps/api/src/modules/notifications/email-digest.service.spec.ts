import { describe, expect, it } from "vitest";

import { digestWindowOpen } from "./email-digest.service";

describe("digestWindowOpen", () => {
  it("opens at 8:00 AM India time and stays open until midnight", () => {
    expect(digestWindowOpen(new Date("2026-12-03T02:29:00Z"))).toBe(false); // 07:59 IST
    expect(digestWindowOpen(new Date("2026-12-03T02:30:00Z"))).toBe(true); // 08:00 IST
    expect(digestWindowOpen(new Date("2026-12-03T18:29:00Z"))).toBe(true); // 23:59 IST
    expect(digestWindowOpen(new Date("2026-12-03T18:30:00Z"))).toBe(false); // 00:00 IST
  });

  it("is open for the :31 UTC run that lands at 8:01 India time", () => {
    expect(digestWindowOpen(new Date("2026-12-03T02:31:00Z"))).toBe(true);
    expect(digestWindowOpen(new Date("2026-12-03T01:31:00Z"))).toBe(false);
  });
});
