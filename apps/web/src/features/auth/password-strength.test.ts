import { describe, expect, it } from "vitest";

import { passwordStrength } from "./password-strength";

describe("passwordStrength", () => {
  it("rates by length first, with a step for a mix of character kinds", () => {
    expect(passwordStrength("")).toEqual({ score: 0, label: "" });
    expect(passwordStrength("short").label).toBe("Too short");
    expect(passwordStrength("abcdefghij").label).toBe("Fair");
    expect(passwordStrength("Abcdefghi1").label).toBe("Good");
    expect(passwordStrength("monsoon highway").label).toBe("Good");
    expect(passwordStrength("monsoon highway drive").label).toBe("Strong");
    expect(passwordStrength("Monsoon-highway-2026").label).toBe("Strong");
  });
});
