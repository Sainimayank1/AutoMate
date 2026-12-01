import { describe, expect, it } from "vitest";

import { escapeHtml } from "./layout";
import { formatIst, templates } from "./templates";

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

  it("dates security notices in IST", () => {
    expect(formatIst(new Date("2026-12-01T04:00:00Z"))).toBe("01/12/2026, 09:30 IST");
    const email = templates.passwordChanged({
      email: "arjun.mehta@example.in",
      at: new Date("2026-12-01T04:00:00Z"),
      everywhere: true,
      resetUrl: "https://app.example.in/forgot-password",
    });
    expect(email.text).toContain("When: 01/12/2026, 09:30 IST");
    expect(email.text).toContain("Devices: Signed out everywhere");
  });
});
