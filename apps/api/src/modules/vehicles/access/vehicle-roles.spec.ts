import { canOnVehicle, manageableRoles } from "@automate/shared";
import { describe, expect, it } from "vitest";

describe("vehicle roles", () => {
  it("lets a driver change only their own records", () => {
    expect(canOnVehicle("DRIVER", "fuel.create")).toBe(true);
    expect(canOnVehicle("DRIVER", "fuel.update")).toBe(false);
    expect(canOnVehicle("DRIVER", "fuel.update", true)).toBe(true);
    // Being the author never adds a permission the role doesn't have.
    expect(canOnVehicle("VIEWER", "fuel.update", true)).toBe(false);
  });

  it("keeps deleting and transferring for the owner", () => {
    for (const permission of ["vehicle.delete", "vehicle.transfer"] as const) {
      expect(canOnVehicle("OWNER", permission)).toBe(true);
      expect(canOnVehicle("CO_OWNER", permission)).toBe(false);
    }
  });

  it("gives out only roles below one's own", () => {
    expect(manageableRoles("OWNER")).toEqual(["CO_OWNER", "ADMIN", "DRIVER", "VIEWER"]);
    expect(manageableRoles("CO_OWNER")).toEqual(["ADMIN", "DRIVER", "VIEWER"]);
    expect(manageableRoles("ADMIN")).toEqual(["DRIVER", "VIEWER"]);
    expect(manageableRoles("DRIVER")).toEqual([]);
  });
});
