import { describe, expect, it } from "vitest";

import { maskSecretPath } from "./logger.config";

describe("maskSecretPath", () => {
  it("masks the token of a calendar feed or unsubscribe link", () => {
    expect(maskSecretPath("/api/v1/calendar/abcDEF_123-xyz.ics")).toBe(
      "/api/v1/calendar/[REDACTED]",
    );
    expect(maskSecretPath("/api/v1/email/unsubscribe/abcDEF_123?x=1")).toBe(
      "/api/v1/email/unsubscribe/[REDACTED]?x=1",
    );
  });

  it("leaves other paths alone", () => {
    expect(maskSecretPath("/api/v1/users/me/calendar-feed")).toBe("/api/v1/users/me/calendar-feed");
    expect(maskSecretPath("/api/v1/email/unsubscribe")).toBe("/api/v1/email/unsubscribe");
  });
});
