import { DEFAULT_REGIONAL } from "@automate/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { fromLocalDateTime, toLocalDateTime } from "@/features/fuel/components/fuel-form-model";
import { useRegionalStore } from "@/stores/regional-store";
import { accountToday } from "@/utils/account-time";

const inZone = (timeZone: string) =>
  useRegionalStore.setState({ regional: { ...DEFAULT_REGIONAL, timeZone } });

describe("the account's clock, whatever the browser's", () => {
  afterEach(() => {
    vi.useRealTimers();
    useRegionalStore.setState({ regional: DEFAULT_REGIONAL });
  });

  it("today is the account's day", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-27T03:00:00Z"));
    expect(accountToday()).toBe("2026-11-27");
    inZone("America/New_York");
    expect(accountToday()).toBe("2026-11-26");
  });

  it("a fill-up's date and time read and write on the account's clock, through daylight saving", () => {
    const instant = new Date("2026-03-08T07:30:00Z");
    expect(toLocalDateTime(instant)).toBe("2026-03-08T13:00");
    expect(fromLocalDateTime("2026-03-08T13:00")).toEqual(instant);
    inZone("America/New_York");
    // 3:30 AM EDT, an hour after the clocks went forward.
    expect(toLocalDateTime(instant)).toBe("2026-03-08T03:30");
    expect(fromLocalDateTime("2026-03-08T03:30")).toEqual(instant);
    expect(fromLocalDateTime("not a date")).toBeNull();
  });
});
