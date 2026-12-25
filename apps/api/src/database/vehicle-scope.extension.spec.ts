import { ForbiddenException } from "@nestjs/common";
import { describe, expect, it } from "vitest";

import { scopedArgs } from "./vehicle-scope.extension";

const guest = { vehicleId: "v1", ownerId: "owner", role: "DRIVER" as const };

describe("scopedArgs", () => {
  it("stamps the signed-in user over any author the caller sent", () => {
    expect(
      scopedArgs("Expense", "create", { data: { createdById: "someone" } }, "me", undefined),
    ).toEqual({ data: { createdById: "me" } });
    expect(
      scopedArgs("Expense", "updateMany", { data: { note: "x" } }, "me", undefined).data,
    ).toEqual({ note: "x", updatedById: "me" });
  });

  it("holds a member's queries to the one vehicle, keeping the caller's own conditions", () => {
    const where = { id: "r1", AND: [{ deletedAt: null }] };
    expect(scopedArgs("Trip", "findFirst", { where }, "me", guest).where).toEqual({
      id: "r1",
      AND: [{ deletedAt: null }, { vehicleId: "v1" }],
    });
    expect(scopedArgs("TripCost", "findMany", {}, "me", guest).where).toEqual({
      AND: [{ trip: { vehicleId: "v1" } }],
    });
    // The owner's own queries are left alone.
    expect(scopedArgs("Trip", "findFirst", { where }, "owner", undefined).where).toBe(where);
  });

  it("refuses to write a member's record to another vehicle", () => {
    for (const [operation, input] of [
      ["create", { data: { vehicleId: "v2" } }],
      ["createMany", { data: [{ vehicleId: "v1" }, { vehicleId: "v2" }] }],
      ["update", { where: { id: "r1" }, data: { vehicleId: "v2" } }],
    ] as const) {
      expect(() => scopedArgs("Expense", operation, input, "me", guest)).toThrow(
        ForbiddenException,
      );
    }
  });
});
