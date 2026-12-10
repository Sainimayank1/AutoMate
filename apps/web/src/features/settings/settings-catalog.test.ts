import { describe, expect, it, vi } from "vitest";

import { searchSettings, settingsGroups } from "@/features/settings/settings-catalog";

vi.mock("@/lib/env", async (original) => ({
  ...(await original<typeof import("@/lib/env")>()),
  offlineEnabled: () => false,
}));

const titles = (query: string) =>
  searchSettings(query).map(({ category, settings }) => [
    category.title,
    settings.map((setting) => setting.title),
  ]);

describe("settings search", () => {
  it("finds a setting by its name, a keyword or its description, in any case", () => {
    expect(titles("quiet hours")).toEqual([
      ["Region & units", ["Time zone"]],
      ["Notifications", ["Quiet hours"]],
    ]);
    expect(titles("RUPEE")).toEqual([["Region & units", ["Currency"]]]);
    expect(titles("whichever comes first")).toEqual([["Notifications", ["Service due"]]]);
  });

  it("needs every word, and groups the matches by category in display order", () => {
    expect(titles("dark mode")).toEqual([["Appearance", ["Theme"]]]);
    expect(titles("password")).toEqual([
      ["Security & devices", ["Password"]],
      ["Notifications", ["Security emails"]],
    ]);
  });

  it("matches a category's name to all of its settings", () => {
    expect(titles("about")).toEqual([["About", ["Build", "Licence"]]]);
  });

  it("finds nothing for blank or unknown words, and skips what this build doesn't have", () => {
    expect(searchSettings("   ")).toEqual([]);
    expect(searchSettings("tyre pressure")).toEqual([]);
    expect(searchSettings("offline")).toEqual([]);
    expect(
      settingsGroups().flatMap(({ categories }) => categories.map(({ id }) => id)),
    ).not.toContain("sync");
  });
});
