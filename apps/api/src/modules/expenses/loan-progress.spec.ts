import { LoanMethod } from "@automate/shared";
import { describe, expect, it } from "vitest";

import { Prisma } from "@/generated/prisma/client";

import { type LoanExpense, paymentsByDay, progressOf, simulationOf } from "./loan-progress";
import { amortise, type LoanTerms } from "./loan-schedule";

const D = (value: string | number) => new Prisma.Decimal(value);
const TODAY = "2026-01-10";
const payment = (date: string, key: string, parts: Partial<Record<"p" | "i" | "c", string>>) => {
  const [principal, interest, charges] = [D(parts.p ?? 0), D(parts.i ?? 0), D(parts.c ?? 0)];
  return {
    id: `${date}-${key}`,
    date,
    title: key,
    notes: null,
    key,
    amount: principal.plus(interest).plus(charges),
    principal,
    interest,
    charges,
  } satisfies LoanExpense;
};
const payments = [
  payment("2025-05-05", "FINANCE.EMI", { p: "10607", i: "6000" }),
  payment("2025-05-05", "FINANCE.PART_PREPAYMENT", { p: "2000" }),
  payment("2025-06-20", "FINANCE.PART_PREPAYMENT", { p: "50000", c: "590" }),
];
const terms: LoanTerms = {
  principal: D("800000"),
  annualRate: D("9"),
  tenureMonths: 60,
  firstEmiDate: "2025-05-05",
  method: LoanMethod.REDUCING,
  rateChanges: [],
  prepayments: [
    { date: "2025-05-05", amount: D("2000") },
    { date: "2025-06-20", amount: D("50000") },
  ],
  paidEmis: new Map([["2025-05-05", D("16607")]]),
};
const rows = amortise(terms);
const progress = (overrides: Partial<Parameters<typeof progressOf>[0]> = {}) =>
  progressOf({
    terms,
    rows,
    payments,
    planned: null,
    interestPaid: D("6000"),
    trackedFrom: "2025-05-05",
    today: TODAY,
    ...overrides,
  });

describe("progressOf", () => {
  it("sets the loan as repaid beside the one agreed, which extras never change", () => {
    const result = progress();
    const agreed = amortise({ ...terms, prepayments: [], paidEmis: undefined });
    expect(result.original).toMatchObject({ emi: "16607.00", emis: 60, endDate: "2030-04-05" });
    expect(result.original.totalInterest).toBe(
      agreed.reduce((total, row) => total.plus(row.interest), D(0)).toFixed(2),
    );
    expect(result.revised.emis).toBe(rows.length);
    expect(result.savings.months).toBe(60 - rows.length);
    expect(result.extra).toEqual({ payments: 2, principal: "52000.00", fees: "590.00" });

    const { interest, soFar, projected, afterFees } = result.savings;
    expect(
      D(interest).equals(D(result.original.totalInterest).minus(result.revised.totalInterest)),
    ).toBe(true);
    expect(D(soFar).plus(projected).equals(interest)).toBe(true);
    expect(D(soFar).greaterThan(0) && D(soFar).lessThan(interest)).toBe(true);
    expect(D(interest).minus(590).equals(afterFees)).toBe(true);
    // Paid and still to come make up the whole.
    expect(
      D(result.interest.paid).plus(result.interest.projected).equals(result.revised.totalInterest),
    ).toBe(true);
    // Jun 2025 to Jan 2026 have no record; only the first EMI does.
    expect(result.unrecordedEmis).toBe(8);
  });

  it("shows the EMI due in a month whose payment came before its due date", () => {
    const { paidByMonth } = progress({
      today: "2025-05-02",
      payments: [payment("2025-05-02", "FINANCE.EMI", { p: "10607", i: "6000" })],
    });
    expect(paidByMonth).toEqual([
      { month: "2025-05", scheduledEmi: "16607.00", emi: "16607.00", extra: "0.00" },
    ]);
  });

  it("has a point for every month of the longer plan, and the months' real payments", () => {
    const { timeline, paidByMonth } = progress();
    expect(timeline).toHaveLength(60);
    expect(timeline.at(-1)).toMatchObject({ originalBalance: "0.00", revisedBalance: "0.00" });
    expect(timeline[1]!.extra).toBe("50000.00");
    expect(paidByMonth.slice(0, 3)).toEqual([
      { month: "2025-05", scheduledEmi: "16607.00", emi: "16607.00", extra: "2000.00" },
      { month: "2025-06", scheduledEmi: "16607.00", emi: "0.00", extra: "50000.00" },
      { month: "2025-07", scheduledEmi: "16607.00", emi: "0.00", extra: "0.00" },
    ]);
  });

  it("projects a planned extra apart from what was really paid", () => {
    const planned = { amount: D("2000"), from: "2025-06-01" };
    const result = progress({ planned });
    expect(result.revised).toEqual(progress().revised);
    expect(result.extra).toEqual(progress().extra);
    expect(result.planned!.emis).toBe(rows.length - result.planned!.months);
    expect(result.planned!.months).toBeGreaterThan(0);
  });
});

describe("simulationOf", () => {
  it("adds the extras from now on, and changes nothing it was given", () => {
    const before = JSON.stringify(terms.prepayments);
    const result = simulationOf(terms, rows, TODAY, { monthlyExtra: "2000", oneTime: "50000" });
    expect(JSON.stringify(terms.prepayments)).toBe(before);
    expect(result.current.emis).toBe(rows.length);
    expect(result.monthsSaved).toBe(rows.length - result.simulated.emis);
    expect(D(result.interestSaved).greaterThan(0)).toBe(true);
    // 50,000 now and 2,000 with each EMI left but the last, which only clears what remains.
    const left = result.simulated.emis - rows.filter((row) => row.date <= TODAY).length;
    const extra = D(result.extraPrincipal);
    expect(extra.greaterThanOrEqualTo(50000 + 2000 * (left - 2))).toBe(true);
    expect(extra.lessThanOrEqualTo(50000 + 2000 * left)).toBe(true);
    // The past is the same in both.
    expect(result.timeline[7]!.simulatedBalance).toBe(result.timeline[7]!.currentBalance);
  });

  it("starts in the month asked for", () => {
    const { timeline } = simulationOf(terms, rows, TODAY, {
      monthlyExtra: "2000",
      from: "2026-06",
    });
    const at = (date: string) => timeline.find((point) => point.date === date)!;
    expect(at("2026-05-05").simulatedBalance).toBe(at("2026-05-05").currentBalance);
    expect(
      D(at("2026-06-05").currentBalance).minus(at("2026-06-05").simulatedBalance).toFixed(2),
    ).toBe("2000.00");
  });
});

describe("paymentsByDay", () => {
  it("reads an EMI and an extra on one day as one payment, each still its own expense", () => {
    const [extra, both] = paymentsByDay(payments);
    expect(extra).toMatchObject({ type: "EXTRA", extraPrincipal: "50000.00", charges: "590.00" });
    expect(both).toMatchObject({
      type: "COMBINED",
      emi: "16607.00",
      extraPrincipal: "2000.00",
      total: "18607.00",
      principal: "12607.00",
      interest: "6000.00",
    });
    expect(both!.entries.map((entry) => entry.type)).toEqual(["EMI", "EXTRA"]);
  });
});
