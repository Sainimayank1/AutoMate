import { describe, expect, it } from "vitest";

import { resolveChange, same } from "./resolve-change";

const server = {
  amount: "650.00",
  title: "Delhi–Jaipur Expressway",
  date: "2026-12-07",
  odometerKm: 8420,
  notes: null,
  fileIds: ["b", "a"],
  filledAt: "2026-12-07T03:30:00.000Z",
};

describe("resolveChange", () => {
  it("an edit already on the server was applied (its answer was lost)", () => {
    expect(resolveChange({ base: { amount: "640" }, mine: { amount: "650" }, server })).toEqual({
      outcome: "applied",
    });
  });

  it("a server change elsewhere (the odometer, another field) is sent again on the new version", () => {
    expect(
      resolveChange({
        base: { title: "Toll", odometerKm: 8000 },
        mine: { title: "Delhi–Jaipur" },
        server: { ...server, title: "Toll" },
      }),
    ).toEqual({ outcome: "rebase" });
  });

  it("a field the form sent unchanged is the server's to change: no conflict over it", () => {
    const base = { title: "FASTag top-up", amount: "500.00" };
    const mine = { title: "FASTag top-up", amount: "550" };
    const renamed = { title: "FASTag top-up (Paytm)", amount: "500.00" };
    expect(resolveChange({ base, mine, server: renamed })).toEqual({ outcome: "rebase" });
    expect(resolveChange({ base, mine, server: { ...renamed, amount: "600.00" } })).toEqual({
      outcome: "conflict",
      fields: ["amount"],
    });
  });

  it("the same field changed to something else on both sides is a conflict, naming it", () => {
    expect(
      resolveChange({
        base: { amount: "600", title: "Delhi–Jaipur Expressway" },
        mine: { amount: "640", title: "Expressway toll" },
        server,
      }),
    ).toEqual({ outcome: "conflict", fields: ["amount"] });
  });

  it("a field the device never saw counts as changed on the server", () => {
    expect(resolveChange({ base: {}, mine: { amount: "640" }, server })).toEqual({
      outcome: "conflict",
      fields: ["amount"],
    });
  });

  it("a delete waits for nobody else's changes: any field changed since is a conflict", () => {
    expect(
      resolveChange({ base: { ...server }, mine: null, server: { ...server, odometerKm: 9000 } }),
    ).toEqual({ outcome: "conflict", fields: ["odometerKm"] });
    expect(resolveChange({ base: { amount: "650" }, mine: null, server })).toEqual({
      outcome: "rebase",
    });
  });
});

describe("same", () => {
  it("reads values the way the API does", () => {
    expect(same("640", "640.00")).toBe(true);
    expect(same(640.5, "0640.50")).toBe(true);
    expect(same("-0.0", "0")).toBe(true);
    expect(same("640.01", "640.1")).toBe(false);
    expect(same("2026-12-07T09:00:00+05:30", "2026-12-07T03:30:00.000Z")).toBe(true);
    expect(same("2026-12-07", "2026-12-08")).toBe(false);
    expect(same("", null)).toBe(true);
    expect(same(undefined, null)).toBe(true);
    expect(same(["a", "b"], ["b", "a"])).toBe(true);
    expect(same(["a"], ["a", "b"])).toBe(false);
    expect(same({ x: 1, y: null }, { x: "1.0" })).toBe(true);
    expect(same("Toll", "toll")).toBe(false);
    expect(same(true, false)).toBe(false);
  });
});
