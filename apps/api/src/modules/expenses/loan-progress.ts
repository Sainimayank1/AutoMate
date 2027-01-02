import {
  addDays,
  addMonths,
  type LoanPayment,
  LoanPaymentType,
  type LoanPlanSummary,
  type LoanProgress,
  type LoanSimulation,
  type LoanSimulationQuery,
} from "@automate/shared";

import { Prisma } from "@/generated/prisma/client";

import { amortise, type LoanTerms, type ScheduleEntry } from "./loan-schedule";

type Decimal = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);
const money = (value: Decimal) => value.toFixed(2);
const sum = <T>(items: T[], of: (item: T) => Decimal) =>
  items.reduce((total, item) => total.plus(of(item)), ZERO);

/** An expense tagged with a loan. */
export type LoanExpense = {
  id: string;
  date: string;
  title: string;
  notes: string | null;
  /** The Finance subcategory's system key, if any. */
  key: string | null;
  amount: Decimal;
  principal: Decimal;
  interest: Decimal;
  charges: Decimal;
};

export const PREPAYMENT_KEY = "FINANCE.PART_PREPAYMENT";
const FEE_KEY = "FINANCE.PREPAYMENT_CHARGES";

export function paymentTypeOf(payment: LoanExpense): LoanPaymentType {
  if (payment.key === PREPAYMENT_KEY) return LoanPaymentType.EXTRA;
  return payment.principal.isZero() ? LoanPaymentType.CHARGES : LoanPaymentType.EMI;
}
const emiOf = (payment: LoanExpense) =>
  paymentTypeOf(payment) === LoanPaymentType.EMI ? payment.principal.plus(payment.interest) : ZERO;
const extraOf = (payment: LoanExpense) =>
  paymentTypeOf(payment) === LoanPaymentType.EXTRA ? payment.principal : ZERO;

/** The loan as agreed: the terms and rate changes only, so no payment ever changes it. */
export const originalRows = ({
  principal,
  annualRate,
  tenureMonths,
  firstEmiDate,
  method,
  rateChanges,
}: LoanTerms) =>
  amortise({
    principal,
    annualRate,
    tenureMonths,
    firstEmiDate,
    method,
    rateChanges,
    prepayments: [],
  });

const totalInterest = (rows: ScheduleEntry[]) => sum(rows, (row) => row.interest);

/** `emi`: the one in force after `today`, or the last. */
function summary(rows: ScheduleEntry[], terms: LoanTerms, today: string): LoanPlanSummary {
  const current = rows.find((row) => row.date > today) ?? rows.at(-1);
  return {
    emi: money(current?.scheduled ?? ZERO),
    emis: rows.length,
    endDate: rows.at(-1)?.date ?? terms.firstEmiDate,
    totalInterest: money(totalInterest(rows)),
  };
}

/** The plan with an extra added from now on, beside the plan as it stands. */
function whatIf(
  terms: LoanTerms,
  rows: ScheduleEntry[],
  today: string,
  extra: { monthly: Decimal; monthlyFrom: string; oneTime: Decimal; oneTimeOn: string },
) {
  // From the next EMI that isn't paid: what's past or already recorded can't get an extra.
  const lastPaid = [...(terms.paidEmis?.keys() ?? [])].sort().at(-1) ?? today;
  const open = addDays(lastPaid > today ? lastPaid : today, 1);
  const simulated = amortise({
    ...terms,
    prepayments: extra.oneTime.greaterThan(0)
      ? [
          ...terms.prepayments,
          { date: extra.oneTimeOn > today ? extra.oneTimeOn : today, amount: extra.oneTime },
        ]
      : terms.prepayments,
    monthlyExtra: extra.monthly.greaterThan(0)
      ? { amount: extra.monthly, from: extra.monthlyFrom > open ? extra.monthlyFrom : open }
      : undefined,
  });
  return {
    rows: simulated,
    monthsSaved: rows.length - simulated.length,
    interestSaved: money(totalInterest(rows).minus(totalInterest(simulated))),
    // What the EMIs no longer repay, the extra did.
    extraPrincipal: money(
      sum(rows, (row) => row.principal).minus(sum(simulated, (row) => row.principal)),
    ),
  };
}

export function simulationOf(
  terms: LoanTerms,
  rows: ScheduleEntry[],
  today: string,
  query: LoanSimulationQuery,
): LoanSimulation {
  const start = query.from ? `${query.from}-01` : today;
  const { rows: simulated, ...saved } = whatIf(terms, rows, today, {
    monthly: new Prisma.Decimal(query.monthlyExtra ?? 0),
    monthlyFrom: start,
    oneTime: new Prisma.Decimal(query.oneTime ?? 0),
    oneTimeOn: start,
  });
  return {
    current: summary(rows, terms, today),
    simulated: summary(simulated, terms, today),
    ...saved,
    timeline: Array.from({ length: Math.max(rows.length, simulated.length) }, (_, k) => ({
      date: addMonths(terms.firstEmiDate, k),
      currentBalance: money(rows[k]?.closingBalance ?? ZERO),
      simulatedBalance: money(simulated[k]?.closingBalance ?? ZERO),
    })),
  };
}

export function progressOf({
  terms,
  rows,
  payments,
  planned,
  interestPaid,
  trackedFrom,
  today,
}: {
  terms: LoanTerms;
  rows: ScheduleEntry[];
  payments: LoanExpense[];
  planned: { amount: Decimal; from: string } | null;
  /** Recorded, plus before tracking. */
  interestPaid: Decimal;
  trackedFrom: string;
  today: string;
}): LoanProgress {
  const original = originalRows(terms);
  const interest = totalInterest(rows);
  const saved = totalInterest(original).minus(interest);
  const due = (row: ScheduleEntry) => row.date <= today;
  const soFar = totalInterest(original.filter(due)).minus(totalInterest(rows.filter(due)));
  const extras = payments.filter((item) => paymentTypeOf(item) === LoanPaymentType.EXTRA);
  const fees = sum(extras, (item) => item.charges).plus(
    sum(
      payments.filter((item) => item.key === FEE_KEY),
      (item) => item.charges,
    ),
  );
  const isPaid = (row: ScheduleEntry) => terms.paidEmis?.has(row.date) ?? false;
  const open = rows.some((row) => row.date > today && !isPaid(row));
  const plan =
    planned && open
      ? whatIf(terms, rows, today, {
          monthly: planned.amount,
          monthlyFrom: planned.from,
          oneTime: ZERO,
          oneTimeOn: today,
        })
      : null;

  const months = new Map<string, { scheduled: Decimal; emi: Decimal; extra: Decimal }>();
  const inMonth = (date: string) => {
    const month = date.slice(0, 7);
    const entry = months.get(month) ?? { scheduled: ZERO, emi: ZERO, extra: ZERO };
    months.set(month, entry);
    return entry;
  };
  for (const payment of payments) {
    if (paymentTypeOf(payment) === LoanPaymentType.CHARGES) continue;
    const month = inMonth(payment.date);
    month.emi = month.emi.plus(emiOf(payment));
    month.extra = month.extra.plus(extraOf(payment));
  }
  for (const row of rows) {
    // Every month with a payment shows its EMI, also one paid ahead of its due date.
    const tracked = row.date >= trackedFrom && row.date <= today;
    if (!tracked && !months.has(row.date.slice(0, 7))) continue;
    const month = inMonth(row.date);
    month.scheduled = month.scheduled.plus(row.scheduled);
  }

  return {
    original: summary(original, terms, today),
    revised: summary(rows, terms, today),
    interest: {
      paid: money(interestPaid),
      projected: money(Prisma.Decimal.max(interest.minus(interestPaid), ZERO)),
    },
    extra: {
      payments: extras.length,
      principal: money(sum(extras, (item) => item.principal)),
      fees: money(fees),
    },
    savings: {
      interest: money(saved),
      soFar: money(soFar),
      projected: money(saved.minus(soFar)),
      afterFees: money(saved.minus(fees)),
      months: original.length - rows.length,
    },
    unrecordedEmis: rows.filter(
      (row) => row.date >= trackedFrom && row.date < today && !isPaid(row),
    ).length,
    planned: plan && {
      ...summary(plan.rows, terms, today),
      monthly: money(planned!.amount),
      from: planned!.from,
      months: plan.monthsSaved,
      interestSaved: plan.interestSaved,
      extraPrincipal: plan.extraPrincipal,
    },
    timeline: Array.from({ length: Math.max(original.length, rows.length) }, (_, k) => {
      const date = addMonths(terms.firstEmiDate, k);
      const row = rows[k];
      return {
        date,
        originalBalance: money(original[k]?.closingBalance ?? ZERO),
        revisedBalance: money(row?.closingBalance ?? ZERO),
        principal: money(row?.principal ?? ZERO),
        interest: money(row?.interest ?? ZERO),
        extra: money(row?.prepayment ?? ZERO),
        past: date <= today || (!!row && isPaid(row)),
      };
    }),
    paidByMonth: [...months]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, entry]) => ({
        month,
        scheduledEmi: money(entry.scheduled),
        emi: money(entry.emi),
        extra: money(entry.extra),
      })),
  };
}

/** A loan's payments a day at a time, newest first: an EMI with an extra reads as one payment. */
export function paymentsByDay(payments: LoanExpense[]): LoanPayment[] {
  const days = new Map<string, LoanExpense[]>();
  for (const payment of payments) {
    days.set(payment.date, [...(days.get(payment.date) ?? []), payment]);
  }
  return [...days]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, items]) => {
      const types = new Set(items.map(paymentTypeOf));
      const emi = types.has(LoanPaymentType.EMI);
      const extra = types.has(LoanPaymentType.EXTRA);
      return {
        date,
        type:
          emi && extra
            ? LoanPaymentType.COMBINED
            : emi
              ? LoanPaymentType.EMI
              : extra
                ? LoanPaymentType.EXTRA
                : LoanPaymentType.CHARGES,
        emi: money(sum(items, emiOf)),
        extraPrincipal: money(sum(items, extraOf)),
        charges: money(sum(items, (item) => item.charges)),
        total: money(sum(items, (item) => item.amount)),
        principal: money(sum(items, (item) => item.principal)),
        interest: money(sum(items, (item) => item.interest)),
        entries: items.map((item) => ({
          expenseId: item.id,
          type: paymentTypeOf(item),
          title: item.title,
          notes: item.notes,
        })),
      };
    });
}
