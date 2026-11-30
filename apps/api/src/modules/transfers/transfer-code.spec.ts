import {
  formatTransferCode,
  isPushServiceUrl,
  TRANSFER_CODE_ALPHABET,
  transferCodeSchema,
} from "@automate/shared";
import { describe, expect, it } from "vitest";

describe("transfer code", () => {
  it("accepts a typed code in any case, with spaces or a dash", () => {
    expect(transferCodeSchema.parse("k7mx-q4pa")).toBe("K7MXQ4PA");
    expect(transferCodeSchema.parse(" K7MX Q4PA ")).toBe("K7MXQ4PA");
    expect(formatTransferCode("K7MXQ4PA")).toBe("K7MX-Q4PA");
  });

  it("refuses codes that can't have been issued", () => {
    for (const code of ["", "K7MX", "K7MXQ4PAX", "K7MXQ4P0", "K7MXQ4PI", "K7MX;Q4P"]) {
      expect(transferCodeSchema.safeParse(code).success).toBe(false);
    }
    expect(TRANSFER_CODE_ALPHABET).not.toMatch(/[01ILO]/);
  });
});

describe("push endpoint", () => {
  it("only accepts the browsers' push services", () => {
    for (const ok of [
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://wns2-par02p.notify.windows.com/w/?token=abc",
      "https://web.push.apple.com/QGx",
    ]) {
      expect(isPushServiceUrl(ok)).toBe(true);
    }
    for (const bad of [
      "http://fcm.googleapis.com/fcm/send/abc",
      "https://fcm.googleapis.com:8443/fcm/send/abc",
      "https://user:pass@fcm.googleapis.com/x",
      "https://127.0.0.1/hook",
      "https://169.254.169.254/latest/meta-data/",
      "https://postgres:5432/",
      "https://fcm.googleapis.com.evil.example/x",
      "https://evilfcm.googleapis.com.example/x",
      "https://evil.example/fcm.googleapis.com",
    ]) {
      expect(isPushServiceUrl(bad)).toBe(false);
    }
  });
});
