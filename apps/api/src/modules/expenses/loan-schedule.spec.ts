import { LoanMethod, PrepaymentEffect } from "@automate/shared";
import { describe, expect, it } from "vitest";

import { Prisma } from "@/generated/prisma/client";

import { amortise, balanceOn, emiFor, type LoanTerms, monthsFor } from "./loan-schedule";

const D = (value: string | number) => new Prisma.Decimal(value);
const terms = (overrides: Partial<LoanTerms> = {}): LoanTerms => ({
  principal: D("800000"),
  annualRate: D("9"),
  tenureMonths: 60,
  firstEmiDate: "2025-05-05",
  method: LoanMethod.REDUCING,
  rateChanges: [],
  prepayments: [],
  ...overrides,
});
const sum = (rows: ReturnType<typeof amortise>, key: "principal" | "interest" | "prepayment") =>
  rows.reduce((total, row) => total.plus(row[key]), D(0));

describe("emiFor / monthsFor", () => {
  it("quotes the EMI to the rupee (₹8,00,000 at 9% for 5 years is ₹16,607)", () => {
    expect(emiFor(D("800000"), D("9").div(1200), 60).toFixed(2)).toBe("16607.00");
    expect(emiFor(D("120000"), D(0), 12).toFixed(2)).toBe("10000.00");
  });

  it("inverts the EMI, and says when an EMI can't cover the interest", () => {
    expect(monthsFor(D("800000"), D("9").div(1200), D("16607"))).toBe(60);
    expect(monthsFor(D("800000"), D("9").div(1200), D("6000"))).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("amortise", () => {
  it("repays exactly the principal over the tenure, the last EMI taking the rounding", () => {
    const rows = amortise(terms());
    expect(rows).toHaveLength(60);
    expect(rows[0]).toMatchObject({ number: 1, date: "2025-05-05" });
    expect(rows[0]!.interest.toFixed(2)).toBe("6000.00"); // 8,00,000 × 0.75%
    expect(rows[0]!.principal.toFixed(2)).toBe("10607.00");
    expect(rows.at(-1)!.date).toBe("2030-04-05");
    expect(rows.at(-1)!.closingBalance.toFixed(2)).toBe("0.00");
    expect(sum(rows, "principal").toFixed(2)).toBe("800000.00");
    // Every EMI but the last is the quoted one.
    expect(rows.slice(0, -1).every((row) => row.emi.toFixed(2) === "16607.00")).toBe(true);
    expect(rows.at(-1)!.emi.minus(16607).abs().lessThan(50)).toBe(true);
  });

  it("keeps the EMI on a prepayment, so the loan ends sooner and costs less interest", () => {
    const base = amortise(terms());
    const rows = amortise(terms({ prepayments: [{ date: "2026-04-20", amount: D("100000") }] }));
    // It counts from the EMI after it: the 12th (5 Apr 2026) is the last one before it.
    expect(rows[11]).toMatchObject({ date: "2026-04-05" });
    expect(rows[11]!.prepayment.toFixed(2)).toBe("100000.00");
    expect(rows[12]!.emi.toFixed(2)).toBe("16607.00");
    expect(rows.length).toBeLessThan(base.length);
    expect(sum(rows, "principal").plus(sum(rows, "prepayment")).toFixed(2)).toBe("800000.00");
    expect(sum(rows, "interest").lessThan(sum(base, "interest"))).toBe(true);
  });

  it("applies a rate rise keeping the EMI (longer loan) or keeping the tenure (higher EMI)", () => {
    const rise = { effectiveFrom: "2026-01-01", annualRate: D("10") };
    const longer = amortise(terms({ rateChanges: [{ ...rise, keepEmi: true }] }));
    expect(longer.length).toBeGreaterThan(60);
    expect(longer[8]!.annualRate.toFixed(2)).toBe("10.00"); // 5 Jan 2026, the first EMI on or after it
    expect(longer[7]!.annualRate.toFixed(2)).toBe("9.00");
    expect(longer[8]!.emi.toFixed(2)).toBe("16607.00");

    const dearer = amortise(terms({ rateChanges: [{ ...rise, keepEmi: false }] }));
    expect(dearer).toHaveLength(60);
    expect(dearer[8]!.emi.greaterThan(16607)).toBe(true);
    for (const rows of [longer, dearer]) {
      expect(sum(rows, "principal").toFixed(2)).toBe("800000.00");
      expect(rows.at(-1)!.closingBalance.isZero()).toBe(true);
    }
  });

  it("keeps the tenure when a kept EMI would no longer cover the interest", () => {
    const rows = amortise(
      terms({ rateChanges: [{ effectiveFrom: "2025-06-01", annualRate: D("30"), keepEmi: true }] }),
    );
    expect(rows).toHaveLength(60);
    expect(rows[1]!.emi.greaterThan(16607)).toBe(true);
  });

  it("spreads flat interest evenly over the tenure", () => {
    const rows = amortise(
      terms({
        principal: D("500000"),
        annualRate: D("8"),
        tenureMonths: 36,
        method: LoanMethod.FLAT,
      }),
    );
    expect(rows).toHaveLength(36);
    // 5,00,000 × 8% × 3 years = 1,20,000 of interest; EMI (5,00,000 + 1,20,000) ÷ 36.
    expect(sum(rows, "interest").toFixed(2)).toBe("120000.00");
    expect(rows[0]!.interest.toFixed(2)).toBe("3333.33");
    expect(rows[0]!.emi.toFixed(2)).toBe("17222.00");
    expect(sum(rows, "principal").toFixed(2)).toBe("500000.00");
  });

  it("handles an interest-free loan", () => {
    const rows = amortise(terms({ principal: D("120000"), annualRate: D(0), tenureMonths: 12 }));
    expect(rows).toHaveLength(12);
    expect(sum(rows, "interest").isZero()).toBe(true);
    expect(rows.every((row) => row.emi.toFixed(2) === "10000.00")).toBe(true);
  });

  const extra = { date: "2026-04-20", amount: D("100000") };

  it("drops the EMI and keeps the end date when that's what the lender does", () => {
    const base = amortise(terms());
    const rows = amortise(
      terms({ prepayments: [extra], prepaymentEffect: PrepaymentEffect.REDUCE_EMI }),
    );
    expect(rows).toHaveLength(60);
    expect(rows[11]!.emi.toFixed(2)).toBe("16607.00");
    expect(rows[12]!.emi.lessThan(16607)).toBe(true);
    // Less interest than without the extra, more than when the loan ends sooner.
    const sooner = amortise(terms({ prepayments: [extra] }));
    expect(sum(rows, "interest").lessThan(sum(base, "interest"))).toBe(true);
    expect(sum(rows, "interest").greaterThan(sum(sooner, "interest"))).toBe(true);
  });

  it("keeps the agreed EMI when extra is paid before the first one", () => {
    const rows = amortise(terms({ prepayments: [{ date: "2025-04-20", amount: D("100000") }] }));
    expect(rows[0]!.openingBalance.toFixed(2)).toBe("700000.00");
    expect(rows[0]!.emi.toFixed(2)).toBe("16607.00");
    expect(rows.length).toBeLessThan(60);
  });

  it("adds several extras in one month, and never repays more than is owed", () => {
    const rows = amortise(
      terms({
        prepayments: [
          { date: "2025-05-06", amount: D("2000") },
          { date: "2025-05-30", amount: D("5000") },
          { date: "2025-06-10", amount: D("9000000") },
        ],
      }),
    );
    expect(rows[0]!.prepayment.toFixed(2)).toBe("7000.00");
    expect(rows).toHaveLength(2);
    expect(rows[1]!.closingBalance.toFixed(2)).toBe("0.00");
    expect(rows[1]!.prepayment.toFixed(2)).toBe(
      rows[1]!.openingBalance.minus(rows[1]!.principal).toFixed(2),
    );
  });

  it("leaves a skipped EMI's interest owed, and follows what was paid for the others", () => {
    const skipped = amortise(terms({ paidEmis: new Map([["2025-06-05", D(0)]]) }));
    // Opening 7,89,393.00 + 0.75% interest: nothing came off.
    expect(skipped[1]).toMatchObject({ date: "2025-06-05" });
    expect(skipped[1]!.emi.toFixed(2)).toBe("0.00");
    expect(skipped[1]!.scheduled.toFixed(2)).toBe("16607.00");
    expect(skipped[1]!.closingBalance.toFixed(2)).toBe("795313.45");
    expect(skipped.length).toBeGreaterThan(60);

    const more = amortise(terms({ paidEmis: new Map([["2025-06-05", D("20000")]]) }));
    expect(more[1]!.principal.toFixed(2)).toBe("14079.55"); // 20,000 − 5,920.45 interest
    expect(more[2]!.emi.toFixed(2)).toBe("16607.00");
  });

  it("carries on from the lender's balance, and folds a small difference into the last EMI", () => {
    const calculated = balanceOn(terms(), "2025-12-31");
    const reported = calculated.plus("12.40");
    const rows = amortise(
      terms({ statements: [{ date: "2025-12-31", outstanding: reported, emi: null }] }),
    );
    expect(rows[7]!.adjustment.toFixed(2)).toBe("12.40");
    expect(rows[8]!.openingBalance.equals(reported)).toBe(true);
    expect(rows).toHaveLength(60);
    expect(rows[8]!.emi.toFixed(2)).toBe("16607.00");

    const dearer = amortise(
      terms({ statements: [{ date: "2025-12-31", outstanding: reported, emi: D("18000") }] }),
    );
    expect(dearer[8]!.emi.toFixed(2)).toBe("18000.00");
    expect(dearer.length).toBeLessThan(60);
    // Nothing owed any more: the loan ends there.
    const closed = amortise(
      terms({ statements: [{ date: "2025-12-31", outstanding: D(0), emi: null }] }),
    );
    expect(closed).toHaveLength(8);
  });

  it("pays an extra with every EMI from a date, for a projection", () => {
    const rows = amortise(terms({ monthlyExtra: { amount: D("2000"), from: "2026-01-01" } }));
    expect(rows[7]!.prepayment.toFixed(2)).toBe("0.00");
    expect(rows[8]!.prepayment.toFixed(2)).toBe("2000.00");
    expect(rows[9]!.prepayment.toFixed(2)).toBe("2000.00");
    expect(rows.length).toBeLessThan(60);
  });

  it("always adds up, and always ends at zero", () => {
    for (const method of [LoanMethod.REDUCING, LoanMethod.FLAT]) {
      for (const prepaymentEffect of Object.values(PrepaymentEffect)) {
        for (const annualRate of ["0", "9", "14.5"]) {
          const rows = amortise(
            terms({
              method,
              prepaymentEffect,
              annualRate: D(annualRate),
              paidEmis: new Map([
                ["2025-07-05", D(0)],
                ["2025-08-05", D("25000")],
              ]),
              prepayments: [extra, { date: "2026-07-01", amount: D("33333.33") }],
              statements: [{ date: "2026-05-31", outstanding: D("590000"), emi: null }],
            }),
          );
          for (const row of rows) {
            const closing = row.openingBalance
              .minus(row.principal)
              .minus(row.prepayment)
              .plus(row.adjustment);
            expect(closing.equals(row.closingBalance)).toBe(true);
            expect(row.closingBalance.isNegative()).toBe(false);
            expect(row.interest.isNegative()).toBe(false);
          }
          expect(rows.at(-1)!.closingBalance.isZero()).toBe(true);
          expect(rows.length).toBeLessThan(70);
        }
      }
    }
  });
});

describe("balanceOn", () => {
  it("counts only what had happened by then", () => {
    const withExtra = terms({ prepayments: [{ date: "2025-06-20", amount: D("50000") }] });
    expect(balanceOn(withExtra, "2025-04-30").toFixed(2)).toBe("800000.00");
    expect(balanceOn(withExtra, "2025-06-19").toFixed(2)).toBe("778706.45");
    expect(balanceOn(withExtra, "2025-06-20").toFixed(2)).toBe("728706.45");
  });
});
