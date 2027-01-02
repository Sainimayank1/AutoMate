import {
  BudgetPeriod,
  BudgetState,
  CostClass,
  ExpenseInsightKind,
  ExpenseKind,
  ExpenseSource,
  LoanMethod,
  LoanPaymentType,
  LoanStatus,
  PaymentMethod,
  PaymentState,
  PrepaymentEffect,
  RecurrenceUnit,
  RecurringStatus,
  RefundReason,
} from "@automate/shared";
import type { ApiResponseSchemaHost } from "@nestjs/swagger";

type Schema = ApiResponseSchemaHost["schema"];

const money = (example: string, nullable = false): Schema => ({
  type: "string",
  nullable,
  example,
});
const text = (example?: string): Schema => ({ type: "string", nullable: true, example });
const date = (example?: string): Schema => ({
  type: "string",
  format: "date",
  nullable: true,
  example,
});

const CATEGORY_REF: Schema = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    key: text("DAILY_USAGE.TOLL"),
    name: { type: "string", example: "Toll" },
    icon: { type: "string", example: "route" },
    costClass: { type: "string", enum: Object.values(CostClass) },
  },
};

/** OpenAPI shape of `Expense` (@automate/shared). */
export const EXPENSE_SCHEMA: Schema = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    vehicleId: { type: "string", format: "uuid" },
    kind: { type: "string", enum: Object.values(ExpenseKind) },
    title: { type: "string", example: "Delhi–Jaipur Expressway" },
    amount: money("640.00"),
    date: { type: "string", format: "date", example: "2026-11-21" },
    category: CATEGORY_REF,
    subcategory: { ...CATEGORY_REF, nullable: true },
    paymentMethod: { type: "string", nullable: true, enum: Object.values(PaymentMethod) },
    vendor: text("NHAI FASTag"),
    odometerKm: { type: "integer", nullable: true },
    description: text(),
    notes: text(),
    source: { type: "string", enum: Object.values(ExpenseSource) },
    sourceId: { type: "string", format: "uuid", nullable: true },
    editable: { type: "boolean" },
    refundOfId: { type: "string", format: "uuid", nullable: true },
    refundReason: { type: "string", nullable: true, enum: Object.values(RefundReason) },
    refundedAmount: money("0.00"),
    shared: {
      type: "object",
      nullable: true,
      properties: {
        groupId: { type: "string", format: "uuid" },
        totalAmount: money("1000.00"),
        vehicleCount: { type: "integer", example: 2 },
      },
    },
    finance: {
      type: "object",
      nullable: true,
      properties: {
        principal: money("10950.00", true),
        interest: money("5734.00", true),
        charges: money("0.00", true),
        loanReference: text("HDFC-AL-0042"),
        loanOutstanding: money("713295.00", true),
        loanId: { type: "string", format: "uuid", nullable: true },
      },
    },
    details: {
      type: "object",
      properties: {
        serviceType: text(),
        partsReplaced: text(),
        partsAmount: money("0.00", true),
        labourAmount: money("0.00", true),
        warrantyUntil: date(),
        provider: text(),
        policyNumber: text(),
        policyStart: date(),
        policyEnd: date(),
      },
    },
    createdAt: { type: "string", format: "date-time" },
    updatedAt: { type: "string", format: "date-time" },
  },
};

export const EXPENSE_DETAIL_SCHEMA: Schema = {
  type: "object",
  allOf: [EXPENSE_SCHEMA],
  properties: {
    refunds: { type: "array", items: EXPENSE_SCHEMA },
    group: {
      type: "array",
      items: {
        type: "object",
        properties: {
          expenseId: { type: "string", format: "uuid" },
          vehicleId: { type: "string", format: "uuid" },
          amount: money("500.00"),
        },
      },
    },
  },
};

export const BULK_RESULT_SCHEMA: Schema = {
  type: "object",
  properties: { affected: { type: "integer" }, skipped: { type: "integer" } },
};

/** OpenAPI shape of `ExpenseCategory` (@automate/shared). */
export const EXPENSE_CATEGORY_SCHEMA: Schema = {
  type: "object",
  properties: {
    ...CATEGORY_REF.properties,
    parentId: { type: "string", format: "uuid", nullable: true },
    custom: { type: "boolean" },
    active: { type: "boolean" },
    usage: { type: "integer", example: 12 },
    subcategories: {
      type: "array",
      items: {
        type: "object",
        properties: {
          ...CATEGORY_REF.properties,
          parentId: { type: "string", format: "uuid", nullable: true },
          custom: { type: "boolean" },
          active: { type: "boolean" },
          usage: { type: "integer", example: 3 },
        },
      },
    },
  },
};

const decimalOrNull = (example: string): Schema => ({ type: "string", nullable: true, example });

/** OpenAPI shape of `ExpenseSummary` (@automate/shared). */
export const EXPENSE_SUMMARY_SCHEMA: Schema = {
  type: "object",
  properties: {
    month: { type: "string", example: "2026-11" },
    operating: {
      type: "object",
      properties: {
        thisMonth: money("11840.00"),
        lastMonth: money("12590.00"),
        lastMonthWindow: {
          type: "object",
          properties: {
            from: { type: "string", format: "date", example: "2026-10-01" },
            to: { type: "string", format: "date", example: "2026-10-27" },
          },
        },
        changePercent: { type: "integer", nullable: true, example: -6 },
        thisYear: money("87710.00"),
        monthsCovered: { type: "integer", example: 9 },
        monthlyAverage: decimalOrNull("9745.56"),
      },
    },
    costPerKm: decimalOrNull("10.38"),
    distanceKm: { type: "integer", nullable: true, example: 8438 },
    loanOutflowThisMonth: money("16684.00"),
    cashOutflowThisMonth: money("28524.00"),
    categories: {
      type: "array",
      items: {
        type: "object",
        properties: {
          category: CATEGORY_REF,
          amount: money("7120.00"),
          percent: { type: "number", example: 60.1 },
        },
      },
    },
  },
};

/** OpenAPI shape of `RecurringPayment` (@automate/shared). */
export const RECURRING_PAYMENT_SCHEMA: Schema = {
  type: "object",
  properties: {
    recurringId: { type: "string", format: "uuid" },
    vehicleId: { type: "string", format: "uuid" },
    title: { type: "string", example: "HDFC Bank EMI" },
    category: CATEGORY_REF,
    dueDate: date("2026-12-05"),
    date: date("2026-12-05"),
    amount: money("16607.00"),
    state: { type: "string", enum: Object.values(PaymentState) },
    postponed: { type: "boolean" },
    expenseId: { type: "string", format: "uuid", nullable: true },
    loan: {
      type: "object",
      nullable: true,
      properties: {
        loanId: { type: "string", format: "uuid" },
        number: { type: "integer", example: 20 },
        of: { type: "integer", example: 60 },
        principal: money("12129.00"),
        interest: money("4478.00"),
      },
    },
  },
};

/** OpenAPI shape of `RecurringExpense` (@automate/shared). */
export const RECURRING_EXPENSE_SCHEMA: Schema = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    vehicleId: { type: "string", format: "uuid" },
    title: { type: "string", example: "Society parking pass" },
    amount: money("1500.00"),
    category: CATEGORY_REF,
    subcategory: { ...CATEGORY_REF, nullable: true },
    paymentMethod: { type: "string", nullable: true, enum: Object.values(PaymentMethod) },
    vendor: text("Prestige Towers RWA"),
    notes: text(),
    every: { type: "integer", example: 1 },
    unit: { type: "string", enum: Object.values(RecurrenceUnit) },
    startDate: date("2026-01-05"),
    endDate: { ...date(), nullable: true },
    reminderDays: { type: "integer", example: 3 },
    status: { type: "string", enum: Object.values(RecurringStatus) },
    loanId: { type: "string", format: "uuid", nullable: true },
    next: { ...RECURRING_PAYMENT_SCHEMA, nullable: true },
    overdue: { type: "integer", example: 0 },
    createdAt: { type: "string", format: "date-time" },
    updatedAt: { type: "string", format: "date-time" },
  },
};

/** OpenAPI shape of `VehicleLoan` (@automate/shared). */
export const VEHICLE_LOAN_SCHEMA: Schema = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    vehicleId: { type: "string", format: "uuid" },
    lender: { type: "string", example: "HDFC Bank" },
    accountNumber: text("AL-0042"),
    principal: money("800000.00"),
    annualRate: money("9.00"),
    tenureMonths: { type: "integer", example: 60 },
    firstEmiDate: date("2025-05-05"),
    method: { type: "string", enum: Object.values(LoanMethod) },
    processingFee: money("5000.00", true),
    emi: money("16607.00"),
    outstanding: money("563204.00"),
    paid: {
      type: "object",
      properties: {
        principal: money("236796.00"),
        interest: money("95345.00"),
        charges: money("0.00"),
        emis: { type: "integer", example: 19 },
      },
    },
    beforeTracking: {
      type: "object",
      description: "EMIs due before the loan was added here (paid outside AutoMate), per schedule",
      properties: {
        emis: { type: "integer", example: 0 },
        principal: money("0.00"),
        interest: money("0.00"),
      },
    },
    repaid: {
      type: "object",
      description: "Recorded here plus before tracking",
      properties: {
        emis: { type: "integer", example: 19 },
        principal: money("236796.00"),
        interest: money("95345.00"),
        total: money("332141.00"),
      },
    },
    emisTotal: { type: "integer", example: 60 },
    emisLeft: { type: "integer", example: 41 },
    endDate: date("2030-04-05"),
    totalInterest: money("196412.00"),
    next: {
      type: "object",
      nullable: true,
      properties: {
        date: date("2026-12-05"),
        amount: money("16607.00"),
        principal: money("12383.00"),
        interest: money("4224.00"),
      },
    },
    recurringId: { type: "string", format: "uuid", nullable: true },
    rateChanges: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          effectiveFrom: date("2026-01-01"),
          annualRate: money("9.50"),
          keepEmi: { type: "boolean" },
        },
      },
    },
    prepaymentEffect: { type: "string", enum: Object.values(PrepaymentEffect) },
    extraMonthly: money("2000.00", true),
    extraFrom: { ...date("2026-12-01"), nullable: true },
    status: { type: "string", enum: Object.values(LoanStatus) },
    statements: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          date: date("2026-11-30"),
          outstanding: money("563310.00"),
          emi: money("16607.00", true),
          calculated: money("563204.00"),
          difference: money("106.00"),
        },
      },
    },
    createdAt: { type: "string", format: "date-time" },
    updatedAt: { type: "string", format: "date-time" },
  },
};

/** OpenAPI shape of `LoanScheduleRow` (@automate/shared). */
export const LOAN_SCHEDULE_ROW_SCHEMA: Schema = {
  type: "object",
  properties: {
    number: { type: "integer", example: 1 },
    date: date("2025-05-05"),
    annualRate: money("9.00"),
    openingBalance: money("800000.00"),
    emi: money("16607.00"),
    interest: money("6000.00"),
    principal: money("10607.00"),
    prepayment: money("0.00"),
    adjustment: money("0.00"),
    closingBalance: money("789393.00"),
    state: {
      type: "string",
      nullable: true,
      enum: Object.values(PaymentState),
      description: "null: before tracking started (paid outside AutoMate, not recorded here)",
    },
    expenseId: { type: "string", format: "uuid", nullable: true },
  },
};

const PLAN_SUMMARY = {
  emi: money("16607.00"),
  emis: { type: "integer", example: 60 },
  endDate: date("2030-04-05"),
  totalInterest: money("196412.00"),
} satisfies Schema["properties"];

/** OpenAPI shape of `LoanProgress` (@automate/shared). */
export const LOAN_PROGRESS_SCHEMA: Schema = {
  type: "object",
  properties: {
    original: { type: "object", properties: PLAN_SUMMARY },
    revised: { type: "object", properties: PLAN_SUMMARY },
    interest: {
      type: "object",
      properties: { paid: money("95345.00"), projected: money("88210.00") },
    },
    extra: {
      type: "object",
      properties: {
        payments: { type: "integer", example: 3 },
        principal: money("17000.00"),
        fees: money("0.00"),
      },
    },
    savings: {
      type: "object",
      properties: {
        interest: money("12857.00"),
        soFar: money("640.00"),
        projected: money("12217.00"),
        afterFees: money("12857.00"),
        months: { type: "integer", example: 2 },
      },
    },
    unrecordedEmis: { type: "integer", example: 0 },
    planned: {
      type: "object",
      nullable: true,
      properties: {
        ...PLAN_SUMMARY,
        monthly: money("2000.00"),
        from: date("2026-12-01"),
        months: { type: "integer", example: 5 },
        interestSaved: money("9120.00"),
        extraPrincipal: money("70000.00"),
      },
    },
    timeline: {
      type: "array",
      items: {
        type: "object",
        properties: {
          date: date("2026-11-05"),
          originalBalance: money("575810.00"),
          revisedBalance: money("563204.00"),
          principal: money("12129.00"),
          interest: money("4478.00"),
          extra: money("2000.00"),
          past: { type: "boolean" },
        },
      },
    },
    paidByMonth: {
      type: "array",
      items: {
        type: "object",
        properties: {
          month: { type: "string", example: "2026-11" },
          scheduledEmi: money("16607.00"),
          emi: money("16607.00"),
          extra: money("2000.00"),
        },
      },
    },
  },
};

const LOAN_PAYMENT_TYPE: Schema = { type: "string", enum: Object.values(LoanPaymentType) };

/** OpenAPI shape of `LoanPayment` (@automate/shared). */
export const LOAN_PAYMENT_SCHEMA: Schema = {
  type: "object",
  properties: {
    date: date("2026-11-05"),
    type: LOAN_PAYMENT_TYPE,
    emi: money("16607.00"),
    extraPrincipal: money("2000.00"),
    charges: money("0.00"),
    total: money("18607.00"),
    principal: money("14129.00"),
    interest: money("4478.00"),
    entries: {
      type: "array",
      items: {
        type: "object",
        properties: {
          expenseId: { type: "string", format: "uuid" },
          type: LOAN_PAYMENT_TYPE,
          title: { type: "string", example: "HDFC Bank EMI 20/60" },
          notes: text("From the bonus"),
        },
      },
    },
  },
};

/** OpenAPI shape of `LoanSimulation` (@automate/shared). */
export const LOAN_SIMULATION_SCHEMA: Schema = {
  type: "object",
  properties: {
    current: { type: "object", properties: PLAN_SUMMARY },
    simulated: { type: "object", properties: PLAN_SUMMARY },
    monthsSaved: { type: "integer", example: 5 },
    interestSaved: money("9120.00"),
    extraPrincipal: money("70000.00"),
    timeline: {
      type: "array",
      items: {
        type: "object",
        properties: {
          date: date("2026-12-05"),
          currentBalance: money("550821.00"),
          simulatedBalance: money("548821.00"),
        },
      },
    },
  },
};

/** OpenAPI shape of `ExpenseTrend` (@automate/shared). */
export const EXPENSE_TREND_SCHEMA: Schema = {
  type: "object",
  properties: {
    months: {
      type: "array",
      items: {
        type: "object",
        properties: {
          month: { type: "string", example: "2026-11" },
          total: money("11840.00"),
          groups: { type: "object", additionalProperties: money("0.00") },
          lastYear: money("9920.00", true),
        },
      },
    },
    total: money("118430.00"),
    previousTotal: money("96210.00", true),
  },
};

/** OpenAPI shape of `Budget` (@automate/shared). */
export const BUDGET_SCHEMA: Schema = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    vehicleId: { type: "string", format: "uuid" },
    category: { ...CATEGORY_REF, nullable: true, description: "null: everything on the vehicle" },
    period: { type: "string", enum: Object.values(BudgetPeriod) },
    amount: money("8000.00"),
    alertPercent: { type: "integer", example: 80 },
    window: {
      type: "object",
      description: "The current month or year in the account's time zone",
      properties: { from: date("2026-11-01"), to: date("2026-11-30") },
    },
    spent: money("6718.21"),
    remaining: { ...money("1281.79"), description: "Negative once over" },
    percent: { type: "integer", example: 83 },
    state: { type: "string", enum: Object.values(BudgetState) },
    createdAt: { type: "string", format: "date-time" },
    updatedAt: { type: "string", format: "date-time" },
  },
};

/** OpenAPI shape of `OwnershipCost` (@automate/shared). */
export const OWNERSHIP_COST_SCHEMA: Schema = {
  type: "object",
  properties: {
    period: { type: "string", enum: ["this_month", "this_year", "all_time"] },
    window: {
      type: "object",
      description: "All time runs from the purchase date (or the first record)",
      properties: { from: date("2026-01-01"), to: date("2026-11-28") },
    },
    operating: money("58210.40"),
    ownership: money("15400.00"),
    financingCharges: money("44520.00"),
    capital: money("6500.00"),
    depreciation: {
      type: "object",
      nullable: true,
      description: "An estimate on the IRDAI schedule; null without a purchase price and date",
      properties: {
        amount: money("146100.00"),
        purchasePrice: money("1145000.00"),
        purchaseDate: date("2025-04-10"),
        ageMonths: { type: "integer", example: 19 },
        percent: { type: "string", example: "17.9" },
        estimatedValue: money("940045.00"),
        beyondSchedule: { type: "boolean" },
      },
    },
    economic: money("270730.40"),
    cashOutflow: money("246950.40"),
    principal: money("133100.00"),
    distanceKm: { type: "integer", nullable: true, example: 8438 },
    economicPerKm: { ...money("32.08"), nullable: true },
    months: { type: "string", example: "10.9" },
    perMonth: money("24837.65"),
  },
};

/** OpenAPI shape of `ExpenseInsights` (@automate/shared). */
export const EXPENSE_INSIGHTS_SCHEMA: Schema = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string", example: "above:0190d4a2-…:2026-11" },
          kind: { type: "string", enum: Object.values(ExpenseInsightKind) },
          tone: { type: "string", enum: ["negative", "neutral"] },
          title: { type: "string", example: "Daily usage is above its usual" },
          explanation: {
            type: "string",
            example: "₹1,350.00 so far this month against ₹500.00 a month on average over Aug–Oct.",
          },
          metric: {
            type: "object",
            nullable: true,
            properties: {
              label: { type: "string", example: "This month so far" },
              value: { type: "string", example: "₹1,350.00" },
              compared: { type: "string", nullable: true, example: "₹500.00 a month usually" },
            },
          },
          action: {
            type: "object",
            properties: {
              label: { type: "string", example: "View transactions" },
              href: { type: "string", example: "/expenses/transactions?category=…" },
            },
          },
        },
      },
    },
    monthsOfHistory: { type: "integer", example: 3 },
  },
};

const IMPORT_ROW_SCHEMA: Schema = {
  type: "object",
  properties: {
    line: { type: "integer", example: 14 },
    date: { ...date("2026-11-21"), nullable: true },
    title: { type: "string", example: "NH-48 FASTag" },
    amount: { ...money("640.00"), nullable: true },
    category: { type: "string", nullable: true, example: "Daily usage" },
    status: { type: "string", enum: ["ready", "duplicate", "skipped", "error"] },
    message: text("Looks like an expense already recorded (same day, amount and category)."),
  },
};

/** OpenAPI shape of `ExpenseImportPreview` (@automate/shared). */
export const EXPENSE_IMPORT_PREVIEW_SCHEMA: Schema = {
  type: "object",
  properties: {
    counts: {
      type: "object",
      properties: {
        ready: { type: "integer", example: 42 },
        duplicate: { type: "integer", example: 2 },
        skipped: { type: "integer", example: 6 },
        error: { type: "integer", example: 1 },
      },
    },
    rows: { type: "array", items: IMPORT_ROW_SCHEMA },
  },
};

/** OpenAPI shape of `ExpenseImportResult` (@automate/shared). */
export const EXPENSE_IMPORT_RESULT_SCHEMA: Schema = {
  type: "object",
  properties: {
    imported: { type: "integer", example: 42 },
    notImported: { type: "integer", example: 9 },
  },
};

/** OpenAPI shape of `ExpenseReport` (@automate/shared). */
export const EXPENSE_REPORT_SCHEMA: Schema = {
  type: "object",
  properties: {
    ownership: OWNERSHIP_COST_SCHEMA,
    categories: {
      type: "array",
      items: {
        type: "object",
        properties: {
          category: CATEGORY_REF,
          amount: money("23638.79"),
          percent: { type: "number", example: 47.4 },
        },
      },
    },
    months: {
      type: "array",
      items: {
        type: "object",
        properties: { month: { type: "string", example: "2026-11" }, total: money("10718.21") },
      },
    },
  },
};
