import { SYSTEM_EXPENSE_CATEGORIES } from "@automate/shared";
import { describe, expect, it } from "vitest";

import { CATEGORY_ALIASES, linkCategoryKey } from "@/features/expenses/link-category";

const systemKeys = SYSTEM_EXPENSE_CATEGORIES.flatMap((category) => [
  category.key,
  ...category.subcategories.map((sub) => sub.key),
]);

describe("link categories", () => {
  it("points every alias at a system category", () => {
    for (const key of Object.values(CATEGORY_ALIASES)) expect(systemKeys).toContain(key);
  });

  it("reads an alias or a key in any case", () => {
    expect(linkCategoryKey("Parking")).toBe("DAILY_USAGE.PARKING");
    expect(linkCategoryKey("repair")).toBe("REPAIRS");
    expect(linkCategoryKey("daily_usage.fastag")).toBe("DAILY_USAGE.FASTAG");
  });
});
