import { z } from "zod";

import { paginationQuerySchema } from "../api/pagination.js";
import {
  blankToNull,
  latestAllowedDate,
  optionalDecimal,
  optionalText,
  positiveDecimal,
  requiredInt,
} from "../common/fields.js";
import { PaymentMethod } from "../common/payment-method.js";
import type { ExpenseCategoryRef } from "./expense.schema.js";
import type { Authored } from "../vehicles/sharing.schema.js";

/**
 * Recurring payments and vehicle loans (Expenses phase 4, docs/architecture/expenses.md §6). A
 * schedule is never a payment: a due date becomes an expense only when it's marked paid.
 */

export const RecurrenceUnit = { DAY: "DAY", WEEK: "WEEK", MONTH: "MONTH", YEAR: "YEAR" } as const;
export type RecurrenceUnit = (typeof RecurrenceUnit)[keyof typeof RecurrenceUnit];

export const RecurringStatus = {
  ACTIVE: "ACTIVE",
  PAUSED: "PAUSED",
  CANCELLED: "CANCELLED",
} as const;
export type RecurringStatus = (typeof RecurringStatus)[keyof typeof RecurringStatus];

/** The frequencies the form offers; anything else is a custom `every` × `unit`. */
export const RECURRENCE_PRESETS = {
  weekly: { every: 1, unit: RecurrenceUnit.WEEK, label: "Weekly" },
  monthly: { every: 1, unit: RecurrenceUnit.MONTH, label: "Monthly" },
  quarterly: { every: 3, unit: RecurrenceUnit.MONTH, label: "Quarterly" },
  half_yearly: { every: 6, unit: RecurrenceUnit.MONTH, label: "Half-yearly" },
  yearly: { every: 1, unit: RecurrenceUnit.YEAR, label: "Yearly" },
} as const;

/** How one due date stands. Scheduled, due and overdue are worked out from today's date. */
export const PaymentState = {
  SCHEDULED: "SCHEDULED",
  DUE: "DUE",
  OVERDUE: "OVERDUE",
  PAID: "PAID",
  SKIPPED: "SKIPPED",
} as const;
export type PaymentState = (typeof PaymentState)[keyof typeof PaymentState];

export const LoanMethod = { REDUCING: "REDUCING", FLAT: "FLAT" } as const;
export type LoanMethod = (typeof LoanMethod)[keyof typeof LoanMethod];

/** What the lender does after a prepayment: the loan ends sooner, or the EMI drops. */
export const PrepaymentEffect = {
  REDUCE_TENURE: "REDUCE_TENURE",
  REDUCE_EMI: "REDUCE_EMI",
} as const;
export type PrepaymentEffect = (typeof PrepaymentEffect)[keyof typeof PrepaymentEffect];

export const LoanStatus = { ACTIVE: "ACTIVE", CLOSED: "CLOSED" } as const;
export type LoanStatus = (typeof LoanStatus)[keyof typeof LoanStatus];

/** What was paid towards a loan on one day. */
export const LoanPaymentType = {
  EMI: "EMI",
  EXTRA: "EXTRA",
  COMBINED: "COMBINED",
  /** Only fees or interest: no EMI and no extra principal. */
  CHARGES: "CHARGES",
} as const;
export type LoanPaymentType = (typeof LoanPaymentType)[keyof typeof LoanPaymentType];

const day = z.iso.date("Enter a valid date");
const optionalDay = z.preprocess(blankToNull, day.nullable()).optional();
const paidDay = day.refine((date) => date <= latestAllowedDate(), "This date is in the future");
const paymentMethod = z
  .preprocess(blankToNull, z.enum(PaymentMethod, { error: "Choose a payment method" }).nullable())
  .optional();
/** % a year, up to two decimals (0 for an interest-free loan). */
const annualRate = z.preprocess(
  (value) => (typeof value === "number" ? String(value) : value),
  z
    .string("Enter the interest rate, e.g. 9.25")
    .trim()
    .regex(/^\d{1,2}(\.\d{1,2})?$/, "Enter the interest rate, e.g. 9.25")
    .refine((value) => Number(value) <= 50, "Enter a rate of 50% or less"),
);
const reminderDaysField = z.coerce
  .number("Enter a number of days")
  .int("Enter whole days")
  .min(0, "Enter 0 or more days")
  .max(60, "Remind at most 60 days ahead");
const reminderDays = reminderDaysField.default(3);

// ---- recurring schedules

export const recurringExpenseFieldsSchema = z.object({
  vehicleId: z.uuid("Choose a vehicle"),
  title: z.string().trim().min(1, "Enter a title").max(120, "Use 120 characters or fewer"),
  amount: positiveDecimal(10, 2, "Enter the amount, e.g. 1500"),
  categoryId: z.uuid("Choose a category"),
  subcategoryId: z.preprocess(blankToNull, z.uuid("Choose a subcategory").nullable()).optional(),
  paymentMethod,
  vendor: optionalText(120),
  notes: optionalText(1000),
  every: requiredInt(1, 365, "Repeat every 1 to 365"),
  unit: z.enum(RecurrenceUnit, { error: "Choose how often" }),
  /** The first due date. */
  startDate: day,
  endDate: optionalDay,
  reminderDays,
});

const endsAfterStart = (value: { startDate?: string; endDate?: string | null }) =>
  !value.startDate || !value.endDate || value.endDate >= value.startDate;

export const createRecurringExpenseSchema = recurringExpenseFieldsSchema
  .extend({ id: z.uuid("Invalid id").optional() })
  .refine(endsAfterStart, {
    path: ["endDate"],
    message: "Ends before it starts",
  });
/**
 * Merged onto the stored schedule and checked whole; the vehicle can't change. Without the
 * create's default: a field left out stays as it is.
 */
export const updateRecurringExpenseSchema = recurringExpenseFieldsSchema
  .omit({ vehicleId: true })
  .extend({ reminderDays: reminderDaysField })
  .partial();

export const recurringListQuerySchema = paginationQuerySchema.extend({
  vehicleId: z.uuid("Choose a vehicle").optional(),
  status: z.enum(RecurringStatus).optional(),
});

/** Upcoming: overdue, due and scheduled in the next 90 days, soonest first. History: newest first. */
export const recurringPaymentsQuerySchema = paginationQuerySchema.extend({
  vehicleId: z.uuid("Choose a vehicle").optional(),
  recurringId: z.uuid().optional(),
  view: z.enum(["upcoming", "history"]).default("upcoming"),
});

export const UPCOMING_DAYS = 90;

/** Marking a due date paid creates its expense, once. */
export const payRecurringSchema = z.object({
  date: paidDay,
  /** Not for a loan EMI, whose amount comes from its schedule. */
  amount: optionalDecimal(10, 2, "Enter the amount paid"),
  /** Loan EMI only: late fees or bounce charges paid with it (a cost, not principal). */
  chargesAmount: optionalDecimal(10, 2, "Enter the charges, e.g. 0"),
  /** Loan EMI only: extra principal paid with it, recorded as its own prepayment. */
  extraPrincipal: optionalDecimal(10, 2, "Enter the extra principal, e.g. 2000"),
  paymentMethod,
  notes: optionalText(1000),
});

export const postponeRecurringSchema = z.object({ to: day });

export type CreateRecurringExpenseValues = z.output<typeof createRecurringExpenseSchema>;
export type CreateRecurringExpenseInput = z.input<typeof createRecurringExpenseSchema>;
export type UpdateRecurringExpenseValues = z.output<typeof updateRecurringExpenseSchema>;
export type RecurringListQuery = z.output<typeof recurringListQuerySchema>;
export type RecurringPaymentsQuery = z.output<typeof recurringPaymentsQuerySchema>;
export type PayRecurringValues = z.output<typeof payRecurringSchema>;
export type PostponeRecurringValues = z.output<typeof postponeRecurringSchema>;

/** One due date of a schedule. */
export interface RecurringPayment {
  recurringId: string;
  vehicleId: string;
  title: string;
  category: ExpenseCategoryRef;
  /** The scheduled date (the payment's identity). */
  dueDate: string;
  /** When it's now due: the postponed date, or the due date. */
  date: string;
  /** What's owed: the schedule's amount, or the loan's EMI for that month. */
  amount: string;
  state: PaymentState;
  postponed: boolean;
  /** The expense recorded when it was paid. */
  expenseId: string | null;
  /** A loan EMI: which one, and its split. */
  loan: {
    loanId: string;
    number: number;
    of: number;
    principal: string;
    interest: string;
    /** The extra the owner plans to pay with this EMI, to confirm when recording it. */
    plannedExtra?: string | null;
  } | null;
}

export interface RecurringExpense extends Authored {
  id: string;
  vehicleId: string;
  title: string;
  amount: string;
  category: ExpenseCategoryRef;
  subcategory: ExpenseCategoryRef | null;
  paymentMethod: PaymentMethod | null;
  vendor: string | null;
  notes: string | null;
  every: number;
  unit: RecurrenceUnit;
  startDate: string;
  endDate: string | null;
  reminderDays: number;
  status: RecurringStatus;
  /** Set for a loan's EMI schedule: edit the loan, not the schedule. */
  loanId: string | null;
  /** The next unpaid due date (overdue first), if any. */
  next: RecurringPayment | null;
  /** Unpaid due dates that have passed. */
  overdue: number;
  createdAt: string;
  updatedAt: string;
}

// ---- vehicle loans

export const vehicleLoanFieldsSchema = z.object({
  vehicleId: z.uuid("Choose a vehicle"),
  lender: z.string().trim().min(1, "Enter the lender").max(80, "Use 80 characters or fewer"),
  accountNumber: optionalText(40),
  principal: positiveDecimal(10, 2, "Enter the loan amount, e.g. 800000"),
  annualRate,
  tenureMonths: requiredInt(1, 120, "Enter the tenure in months, 1 to 120"),
  firstEmiDate: day,
  method: z.enum(LoanMethod).default(LoanMethod.REDUCING),
  processingFee: optionalDecimal(10, 2, "Enter the processing fee, e.g. 5000"),
  /** Left out: REDUCE_TENURE, what most lenders do. */
  prepaymentEffect: z.enum(PrepaymentEffect).optional(),
  /** An extra planned with every EMI from a date (0 or blank: none). Never a payment by itself. */
  extraMonthly: optionalDecimal(10, 2, "Enter the extra amount, e.g. 2000"),
  extraFrom: optionalDay,
  /** For the EMI schedule. */
  paymentMethod,
  reminderDays,
});

/** `id`: made on the device, so a replayed create returns the loan it made. */
export const createVehicleLoanSchema = vehicleLoanFieldsSchema.extend({
  id: z.uuid("Invalid id").optional(),
});
/** Without the create's defaults: a field left out of an edit stays as it is. */
export const updateVehicleLoanSchema = vehicleLoanFieldsSchema
  .omit({ vehicleId: true })
  .extend({ method: z.enum(LoanMethod), reminderDays: reminderDaysField })
  .partial();

export const loanRateChangeSchema = z.object({
  /** Made on the device, so a replayed create returns the record it made (api-conventions.md §8). */
  id: z.uuid("Invalid id").optional(),
  effectiveFrom: day,
  annualRate,
  /** Keep the EMI and change the tenure (the usual bank default), or the reverse. */
  keepEmi: z.boolean().default(true),
});

/** Extra principal paid towards a loan; it's saved as a Finance expense tagged with the loan. */
export const loanExtraPaymentSchema = z.object({
  id: z.uuid("Invalid id").optional(),
  date: paidDay,
  amount: positiveDecimal(10, 2, "Enter the extra principal, e.g. 10000"),
  /** The lender's prepayment fee, paid on top: a cost, not principal. */
  chargesAmount: optionalDecimal(10, 2, "Enter the fee, e.g. 0"),
  paymentMethod,
  notes: optionalText(1000),
});

/** The balance the lender reported: the schedule carries on from it. */
export const loanStatementSchema = z.object({
  id: z.uuid("Invalid id").optional(),
  date: paidDay,
  outstanding: z.preprocess(
    (value) => blankToNull(value) ?? undefined,
    z
      .string("Enter the outstanding balance, e.g. 563204")
      .transform((value) => value.replace(/[,\s]/g, ""))
      .pipe(
        z.string().regex(/^\d{1,10}(\.\d{1,2})?$/, "Enter the outstanding balance, e.g. 563204"),
      ),
  ),
  /** Only when the lender's EMI differs from the one shown. */
  emi: z
    .preprocess(blankToNull, positiveDecimal(10, 2, "Enter the EMI, e.g. 15587").nullable())
    .optional(),
});

export const loanPaymentsQuerySchema = paginationQuerySchema.extend({
  /** EMI or EXTRA also finds days that had both. */
  type: z.enum(["EMI", "EXTRA"]).optional(),
});

/** A what-if: nothing is saved. */
export const loanSimulationQuerySchema = z
  .object({
    monthlyExtra: optionalDecimal(10, 2, "Enter the extra amount, e.g. 2000"),
    oneTime: optionalDecimal(10, 2, "Enter the one-time amount, e.g. 50000"),
    /** The month it starts (YYYY-MM); this month when left out. */
    from: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Choose a month")
      .optional(),
  })
  .refine((value) => [value.monthlyExtra, value.oneTime].some((amount) => Number(amount) > 0), {
    path: ["monthlyExtra"],
    message: "Enter a monthly or a one-time extra payment",
  });

export const vehicleLoanListQuerySchema = paginationQuerySchema.extend({
  vehicleId: z.uuid("Choose a vehicle").optional(),
});

export type CreateVehicleLoanValues = z.output<typeof createVehicleLoanSchema>;
export type CreateVehicleLoanInput = z.input<typeof createVehicleLoanSchema>;
export type UpdateVehicleLoanValues = z.output<typeof updateVehicleLoanSchema>;
export type LoanRateChangeValues = z.output<typeof loanRateChangeSchema>;
export type LoanExtraPaymentValues = z.output<typeof loanExtraPaymentSchema>;
export type LoanStatementValues = z.output<typeof loanStatementSchema>;
export type LoanPaymentsQuery = z.output<typeof loanPaymentsQuerySchema>;
export type LoanSimulationQuery = z.output<typeof loanSimulationQuerySchema>;
export type VehicleLoanListQuery = z.output<typeof vehicleLoanListQuerySchema>;

/** One month of the amortisation schedule. Money is a decimal string. */
export interface LoanScheduleRow {
  number: number;
  date: string;
  annualRate: string;
  openingBalance: string;
  emi: string;
  interest: string;
  principal: string;
  /** Prepayments recorded since the previous EMI (they reduce the balance after this one). */
  prepayment: string;
  /** What a lender's statement moved the balance by (signed). */
  adjustment: string;
  closingBalance: string;
  /** From the EMI schedule: paid, skipped, due…; null before tracking started (not known). */
  state: PaymentState | null;
  expenseId: string | null;
}

export interface LoanRateChange {
  id: string;
  effectiveFrom: string;
  annualRate: string;
  keepEmi: boolean;
}

export interface LoanStatement {
  id: string;
  date: string;
  /** What the lender reported. */
  outstanding: string;
  emi: string | null;
  /** What AutoMate had worked out for that day, and the lender's figure less it (signed). */
  calculated: string;
  difference: string;
}

/** A repayment plan in brief. */
export interface LoanPlanSummary {
  emi: string;
  emis: number;
  endDate: string;
  totalInterest: string;
}

/**
 * `GET /vehicle-loans/:id/progress`: the loan as agreed (never changed by extra payments; it
 * follows rate changes, which extra payments don't cause) beside the loan as it's being repaid.
 */
export interface LoanProgress {
  original: LoanPlanSummary;
  /** With the payments recorded so far; later EMIs are assumed paid on schedule. */
  revised: LoanPlanSummary;
  /** `paid`: recorded, plus before tracking. `projected`: still to come. */
  interest: { paid: string; projected: string };
  /** Extra principal recorded, and the fees paid for it. */
  extra: { payments: number; principal: string; fees: string };
  /** Against the original. `soFar` is in EMIs already due; `projected` only if the plan is kept. */
  savings: {
    interest: string;
    soFar: string;
    projected: string;
    /** The whole saving less prepayment fees. */
    afterFees: string;
    months: number;
  };
  /** EMIs past due with no record: counted as paid on schedule. Skipped ones aren't. */
  unrecordedEmis: number;
  /** The planned monthly extra, if kept up from here; an estimate. */
  planned:
    | (LoanPlanSummary & {
        monthly: string;
        from: string;
        months: number;
        interestSaved: string;
        extraPrincipal: string;
      })
    | null;
  /** One point per EMI date, to the later of the two ends. */
  timeline: {
    date: string;
    /** Owed after that month. */
    originalBalance: string;
    revisedBalance: string;
    /** The revised plan's month; zero once it has ended. */
    principal: string;
    interest: string;
    extra: string;
    /** Due by today, or paid early. */
    past: boolean;
  }[];
  /** What was recorded, by the month it was paid in, oldest first. */
  paidByMonth: { month: string; scheduledEmi: string; emi: string; extra: string }[];
}

/** One day's payments towards a loan; each entry is the expense to edit or delete. */
export interface LoanPayment {
  date: string;
  type: LoanPaymentType;
  emi: string;
  extraPrincipal: string;
  charges: string;
  total: string;
  /** All principal repaid, and the interest, that day. */
  principal: string;
  interest: string;
  entries: { expenseId: string; type: LoanPaymentType; title: string; notes: string | null }[];
}

/** A what-if beside the plan as it stands. Nothing is saved. */
export interface LoanSimulation {
  current: LoanPlanSummary;
  simulated: LoanPlanSummary;
  monthsSaved: number;
  interestSaved: string;
  extraPrincipal: string;
  timeline: { date: string; currentBalance: string; simulatedBalance: string }[];
}

export interface VehicleLoan extends Authored {
  id: string;
  vehicleId: string;
  lender: string;
  accountNumber: string | null;
  principal: string;
  /** The rate today (after any rate change). */
  annualRate: string;
  tenureMonths: number;
  firstEmiDate: string;
  method: LoanMethod;
  processingFee: string | null;
  /** The EMI today. */
  emi: string;
  /** Per the schedule, after the last EMI due by today. */
  outstanding: string;
  /** From the EMIs and prepayments actually recorded. */
  paid: { principal: string; interest: string; charges: string; emis: number };
  /** EMIs that fell due before the loan was added here (paid outside AutoMate), per schedule. */
  beforeTracking: { emis: number; principal: string; interest: string };
  /** Both together: what the loan has had repaid so far. */
  repaid: {
    emis: number;
    principal: string;
    interest: string;
    /** Charges included. */
    total: string;
  };
  emisTotal: number;
  /** EMIs neither recorded, skipped nor before tracking. */
  emisLeft: number;
  /** The last EMI's date per the schedule (it moves with prepayments and rate changes). */
  endDate: string;
  /** Interest over the whole schedule. */
  totalInterest: string;
  next: { date: string; amount: string; principal: string; interest: string } | null;
  recurringId: string | null;
  rateChanges: LoanRateChange[];
  prepaymentEffect: PrepaymentEffect;
  extraMonthly: string | null;
  extraFrom: string | null;
  /** CLOSED once nothing is owed and no EMI is left to record. */
  status: LoanStatus;
  /** Balances the lender reported, oldest first. */
  statements: LoanStatement[];
  createdAt: string;
  updatedAt: string;
}
