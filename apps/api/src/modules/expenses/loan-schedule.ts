import { addMonths, LoanMethod, PrepaymentEffect } from "@automate/shared";

import { Prisma } from "@/generated/prisma/client";

type Decimal = Prisma.Decimal;

const ZERO = new Prisma.Decimal(0);
const toPaise = (value: Decimal) => value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
const toRupee = (value: Decimal) => value.toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP);
const monthlyRate = (annualRate: Decimal) => annualRate.div(1200);

/** A schedule never runs past this many EMIs (a rate rise kept on the same EMI can stretch it). */
const MAX_EMIS = 600;

export type LoanTerms = {
  principal: Decimal;
  annualRate: Decimal;
  tenureMonths: number;
  /** YYYY-MM-DD; later EMIs fall on the same day of each month (clamped to its length). */
  firstEmiDate: string;
  method: LoanMethod;
  rateChanges: { effectiveFrom: string; annualRate: Decimal; keepEmi: boolean }[];
  /** Part-prepayments of principal. */
  prepayments: { date: string; amount: Decimal }[];
  /** What the lender does after a prepayment; the tenure shortens when left out. */
  prepaymentEffect?: PrepaymentEffect;
  /** What was really paid for an EMI, by its due date (charges left out; 0 for a skipped one). */
  paidEmis?: ReadonlyMap<string, Decimal>;
  /** Balances the lender reported: the schedule carries on from them. */
  statements?: { date: string; outstanding: Decimal; emi: Decimal | null }[];
  /** An extra paid with every EMI from a date: a projection, never a recorded payment. */
  monthlyExtra?: { amount: Decimal; from: string };
};

export type ScheduleEntry = {
  number: number;
  date: string;
  annualRate: Decimal;
  openingBalance: Decimal;
  /** What the schedule asks for; `emi` is what was paid when that's recorded. */
  scheduled: Decimal;
  emi: Decimal;
  interest: Decimal;
  principal: Decimal;
  prepayment: Decimal;
  /** What a lender's statement moved the balance by. */
  adjustment: Decimal;
  closingBalance: Decimal;
};

/**
 * The EMI that repays `balance` over `months` at a monthly rate (the annuity formula), to the
 * rupee as lenders quote it; the last EMI absorbs the rounding.
 * shortcut: whole units in every currency (a USD loan gets $350, not $350.47; the total stays
 * exact); pass the currency in if lenders elsewhere quote EMIs to the cent.
 */
export function emiFor(balance: Decimal, rate: Decimal, months: number): Decimal {
  if (months <= 1) return toPaise(balance.plus(balance.times(rate)));
  if (rate.isZero()) return toRupee(balance.div(months));
  const growth = rate.plus(1).pow(months);
  return toRupee(balance.times(rate).times(growth).div(growth.minus(1)));
}

/** How many EMIs of `emi` repay `balance` at a monthly rate (inverse of the annuity formula). */
export function monthsFor(balance: Decimal, rate: Decimal, emi: Decimal): number {
  if (balance.lessThanOrEqualTo(0)) return 0;
  if (rate.isZero()) return balance.div(emi).ceil().toNumber();
  const interest = balance.times(rate);
  if (emi.lessThanOrEqualTo(interest)) return Number.POSITIVE_INFINITY;
  return emi
    .div(emi.minus(interest))
    .ln()
    .div(rate.plus(1).ln())
    .toDecimalPlaces(6)
    .ceil()
    .toNumber();
}

/**
 * The amortisation schedule (docs/architecture/expenses.md §6), in exact decimals:
 * - Reducing balance: each EMI pays the month's interest on the balance, the rest is principal.
 * - Flat: interest on the original principal for the whole tenure, spread evenly.
 * - A rate change applies from the first EMI on or after it: the EMI stays and the tenure moves
 *   (or, when asked or when the EMI would no longer cover the interest, the tenure stays).
 * - A prepayment counts from the next EMI: it lowers the balance after the last EMI on or before
 *   its date. Then the EMI stays and the loan ends sooner, or the EMI drops and the end stays.
 * - An EMI paid short, over or not at all leaves its interest owed and moves the balance by what
 *   was paid; one with no record counts as paid on schedule.
 * - A lender's statement replaces the balance on its date (and the EMI, when it gives one).
 */
export function amortise(terms: LoanTerms): ScheduleEntry[] {
  const changes = [...terms.rateChanges].sort((a, b) =>
    a.effectiveFrom.localeCompare(b.effectiveFrom),
  );
  const prepayments = [...terms.prepayments].sort((a, b) => a.date.localeCompare(b.date));
  const statements = [...(terms.statements ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  const flat = terms.method === LoanMethod.FLAT;
  const lowersEmi = terms.prepaymentEffect === PrepaymentEffect.REDUCE_EMI;
  const flatInterest = toPaise(
    terms.principal.times(terms.annualRate).times(terms.tenureMonths).div(1200),
  );
  const flatMonthly = toPaise(flatInterest.div(terms.tenureMonths));
  let annualRate = terms.annualRate;
  let balance = terms.principal;
  // The contracted tenure: its last EMI absorbs the rupee rounding.
  let remaining = terms.tenureMonths;
  let flatInterestLeft = flatInterest;

  /** The EMI that clears what's owed over that many EMIs (a flat loan's interest is owed too). */
  const emiOver = (months: number) =>
    flat
      ? toRupee(balance.plus(flatInterestLeft).div(months))
      : emiFor(balance, monthlyRate(annualRate), months);
  /** How many EMIs of `emi` that takes. */
  const emisLeft = () =>
    flat
      ? balance.plus(flatInterestLeft).div(emi).ceil().toNumber()
      : monthsFor(balance, monthlyRate(annualRate), emi);
  let emi = emiOver(terms.tenureMonths);
  /** Within a rupee an EMI, the last one absorbs the difference (as the schedule's own rounding). */
  const fits = (months: number) => emiOver(months).minus(emi).abs().lessThanOrEqualTo(1);

  /** After extra principal. */
  const afterPrepayment = () => {
    if (lowersEmi && remaining > 0) emi = emiOver(remaining);
    else if (flat) remaining = balance.div(emi.minus(flatMonthly)).ceil().toNumber();
    else remaining = emisLeft();
  };
  /** After the balance or the EMI changed for another reason: the plan stays while it still fits. */
  const refit = (keepEmi = !lowersEmi) => {
    remaining = Math.max(remaining, 1);
    if (fits(remaining)) return;
    const months = emisLeft();
    if (!keepEmi || !Number.isFinite(months) || months > MAX_EMIS) emi = emiOver(remaining);
    else remaining = months > 1 && fits(months - 1) ? months - 1 : months;
  };
  /** Applies what happened before `until`, in date order (a statement includes its own day). */
  const settle = (until: string) => {
    let prepaid = ZERO;
    let adjusted = ZERO;
    const prepay = (upTo: (date: string) => boolean) => {
      let amount = ZERO;
      while (prepayments.length && upTo(prepayments[0]!.date)) {
        amount = amount.plus(prepayments.shift()!.amount);
      }
      amount = Prisma.Decimal.min(amount, balance);
      if (!amount.greaterThan(0)) return;
      balance = balance.minus(amount);
      prepaid = prepaid.plus(amount);
      if (balance.greaterThan(0)) afterPrepayment();
    };
    while (statements.length && statements[0]!.date < until) {
      const statement = statements.shift()!;
      prepay((date) => date <= statement.date);
      adjusted = adjusted.plus(statement.outstanding.minus(balance));
      const moved = !statement.outstanding.equals(balance);
      balance = statement.outstanding;
      if (!balance.greaterThan(0)) continue;
      if (statement.emi) {
        emi = statement.emi;
        refit(true);
      } else if (moved) refit();
    }
    prepay((date) => date < until);
    return { prepaid, adjusted };
  };

  settle(terms.firstEmiDate);
  const rows: ScheduleEntry[] = [];
  for (let k = 0; balance.greaterThan(0) && k < MAX_EMIS; k++) {
    const date = addMonths(terms.firstEmiDate, k);
    const next = addMonths(terms.firstEmiDate, k + 1);
    if (!flat) {
      while (changes.length && changes[0]!.effectiveFrom <= date) {
        const change = changes.shift()!;
        annualRate = change.annualRate;
        const rate = monthlyRate(annualRate);
        const stretched = monthsFor(balance, rate, emi);
        if (!change.keepEmi || !Number.isFinite(stretched) || stretched > MAX_EMIS) {
          emi = emiFor(balance, rate, Math.max(remaining, 1));
          remaining = Math.max(remaining, 1);
        } else {
          remaining = stretched;
        }
      }
    }
    const interest = flat
      ? remaining <= 1
        ? flatInterestLeft
        : Prisma.Decimal.min(flatMonthly, flatInterestLeft)
      : toPaise(balance.times(monthlyRate(annualRate)));
    let principal = emi.minus(interest);
    // The last EMI (or one that would overpay) repays exactly what's left.
    if (remaining <= 1 || principal.greaterThanOrEqualTo(balance)) principal = balance;
    const scheduled = principal.plus(interest);
    const paid = terms.paidEmis?.get(date);
    const offPlan = !!paid && !paid.equals(scheduled);
    if (offPlan) principal = Prisma.Decimal.min(paid.minus(interest), balance);
    const opening = balance;
    balance = balance.minus(principal);
    flatInterestLeft = flatInterestLeft.minus(interest);
    remaining -= 1;
    if (offPlan && balance.greaterThan(0)) refit();
    if (terms.monthlyExtra && date >= terms.monthlyExtra.from) {
      prepayments.unshift({ date, amount: terms.monthlyExtra.amount });
    }
    const { prepaid, adjusted } = settle(next);
    rows.push({
      number: k + 1,
      date,
      annualRate,
      openingBalance: opening,
      scheduled,
      emi: principal.plus(interest),
      interest,
      principal,
      prepayment: prepaid,
      adjustment: adjusted,
      closingBalance: balance,
    });
  }
  return rows;
}

/** What's owed after everything on or before `date` (the first EMIs' principal, less extras). */
export function balanceOn(terms: LoanTerms, date: string): Decimal {
  const upTo = <T extends { date: string }>(items: T[]) => items.filter((i) => i.date <= date);
  const rows = amortise({
    ...terms,
    prepayments: upTo(terms.prepayments),
    statements: upTo(terms.statements ?? []),
    monthlyExtra: undefined,
  });
  return (
    rows.filter((row) => row.date <= date).at(-1)?.closingBalance ?? rows[0]?.openingBalance ?? ZERO
  );
}
