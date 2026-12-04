import { DEFAULT_REGIONAL } from "@automate/shared";
import { describe, expect, it } from "vitest";

import { INDIA_TEXT, textFormat } from "@/common/format";

import { escapeHtml } from "./layout";
import { formatAt, templates } from "./templates";

describe("email templates", () => {
  it("puts the code in both versions and the subject the spec asks for", () => {
    const email = templates.verificationCode({ code: "482913", minutes: 10 });
    expect(email.subject).toBe("Verify your email to get started with AutoMate");
    expect(email.html).toContain(">482913<");
    expect(email.text).toContain("482913");
    expect(email.text).toContain("It expires in 10 minutes.");
    expect(email.html).toContain('<meta name="color-scheme" content="dark">');
  });

  it("escapes every value that reaches the HTML", () => {
    const email = templates.passwordReset({
      email: '"><script>alert(1)</script>@x.in',
      link: "https://app.example.in/reset-password#token=a&b",
      minutes: 30,
    });
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("&lt;script&gt;");
    expect(email.html).toContain('href="https://app.example.in/reset-password#token=a&amp;b"');
    expect(email.text).toContain(
      "Set a new password: https://app.example.in/reset-password#token=a&b",
    );
    expect(escapeHtml(`<a href='x'>&</a>`)).toBe("&lt;a href=&#39;x&#39;&gt;&amp;&lt;/a&gt;");
  });

  it("dates security notices on the account's clock, with its zone", () => {
    const at = new Date("2026-12-01T04:00:00Z");
    expect(formatAt(at, INDIA_TEXT)).toBe("01/12/2026, 09:30 IST");
    const newYork = textFormat({
      ...DEFAULT_REGIONAL,
      locale: "en-US",
      dateFormat: "MDY",
      timeZone: "America/New_York",
    });
    expect(formatAt(at, newYork)).toBe("11/30/2026, 23:00 GMT-5");
    const email = templates.passwordChanged({
      email: "arjun.mehta@example.in",
      at,
      text: INDIA_TEXT,
      everywhere: true,
      resetUrl: "https://app.example.in/forgot-password",
    });
    expect(email.text).toContain("When: 01/12/2026, 09:30 IST");
    expect(email.text).toContain("Devices: Signed out everywhere");
  });

  describe("reminderDigest", () => {
    const base = {
      appUrl: "https://app.example.in/notifications",
      settingsUrl: "https://app.example.in/settings",
      unsubscribeUrl: "https://app.example.in/unsubscribe#token=abc",
      timeZone: "Asia/Kolkata",
    };
    const item = (title: string, vehicle: string | null, urgent = false) => ({
      title,
      vehicle,
      urgent,
      category: "Documents",
      url: `https://app.example.in/documents/${title.length}`,
    });

    it("groups items by vehicle, marks urgent ones and counts the rest", () => {
      const email = templates.reminderDigest({
        ...base,
        items: [
          item("Insurance expired on 1 Dec 2026", "Hyundai Creta", true),
          item("Check tyre pressure is due on 5 Dec 2026", null),
          item("PUC expires on 9 Dec 2026", "Hyundai Creta"),
        ],
        more: 2,
      });
      expect(email.subject).toBe("5 reminders need your attention");
      expect(email.text).toContain("5 new reminders in AutoMate, 1 urgent.");
      expect(email.text).toContain(
        "Hyundai Creta\n- Insurance expired on 1 Dec 2026 (Urgent · Documents): https://app.example.in/documents/31\n- PUC expires on 9 Dec 2026 (Documents)",
      );
      expect(email.text).toContain("General\n- Check tyre pressure");
      expect(email.text).toContain("And 2 more in AutoMate.");
      expect(email.text).toContain("Open AutoMate: https://app.example.in/notifications");
      expect(email.text).toContain("Unsubscribe: https://app.example.in/unsubscribe#token=abc");
      expect(email.html).toContain('href="https://app.example.in/unsubscribe#token=abc"');
      expect(email.html).toContain(">Manage in Settings<");
    });

    it("says it once for a single reminder and needs no vehicle label then", () => {
      const email = templates.reminderDigest({
        ...base,
        items: [item("Renew KYC", null)],
        more: 0,
      });
      expect(email.subject).toBe("1 reminder needs your attention");
      expect(email.text).toContain("1 new reminder in AutoMate.");
      expect(email.text).not.toContain("General");
    });

    it("says when it comes on the account's clock", () => {
      const digest = (timeZone: string) =>
        templates.reminderDigest({ ...base, timeZone, items: [], more: 1 }).text;
      expect(digest("Asia/Kolkata")).toContain("around 8:00 AM India time");
      expect(digest("America/New_York")).toContain("around 8:00 AM New York time");
    });

    it("escapes the user's own text", () => {
      const email = templates.reminderDigest({
        ...base,
        items: [item('<img src=x onerror="alert(1)">', "<b>Car</b>")],
        more: 0,
      });
      expect(email.html).not.toContain("<img");
      expect(email.html).not.toContain("<b>Car");
      expect(email.html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    });
  });
});
