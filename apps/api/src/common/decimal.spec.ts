import { describe, expect, it } from "vitest";

import { Prisma } from "@/generated/prisma/client";

import { decimalText } from "./decimal";

describe("decimalText", () => {
  it("keeps the usual decimals and adds only digits that aren't zeros", () => {
    expect(decimalText(new Prisma.Decimal("104.320000"), 3)).toBe("104.320");
    expect(decimalText(new Prisma.Decimal("0.913771"), 3)).toBe("0.913771");
    expect(decimalText(new Prisma.Decimal("18.5"), 2)).toBe("18.50");
    expect(decimalText(new Prisma.Decimal(7100).div(70), 2, 4)).toBe("101.4286");
    expect(decimalText(new Prisma.Decimal("84"), 2, 4)).toBe("84.00");
  });
});
