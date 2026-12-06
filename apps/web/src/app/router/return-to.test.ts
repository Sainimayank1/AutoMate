import { describe, expect, it } from "vitest";

import { returnTo } from "@/app/router/return-to";

describe("returnTo", () => {
  it("keeps the path, query and hash", () => {
    expect(
      returnTo({ pathname: "/expenses/new", search: "?category=parking&vehicle=v1", hash: "#top" }),
    ).toBe("/expenses/new?category=parking&vehicle=v1#top");
    expect(returnTo({ pathname: "/trips" })).toBe("/trips");
  });

  it("goes to the dashboard for anything that isn't a path on this site", () => {
    for (const pathname of ["//evil.example/x", "/\\evil.example", "https://evil.example", ""]) {
      expect(returnTo({ pathname, search: "?a=1" })).toBe("/dashboard");
    }
    expect(returnTo(undefined)).toBe("/dashboard");
    expect(returnTo({ pathname: 42 })).toBe("/dashboard");
  });
});
