import {
  budgetListQuerySchema,
  createBudgetSchema,
  createRecurringExpenseSchema,
  createVehicleLoanSchema,
  loanExtraPaymentSchema,
  loanPaymentsQuerySchema,
  loanRateChangeSchema,
  loanSimulationQuerySchema,
  loanStatementSchema,
  paginationQuerySchema,
  payRecurringSchema,
  postponeRecurringSchema,
  recurringListQuerySchema,
  recurringPaymentsQuerySchema,
  updateBudgetSchema,
  updateRecurringExpenseSchema,
  updateVehicleLoanSchema,
  vehicleLoanListQuerySchema,
} from "@automate/shared";
import { NotFoundException } from "@nestjs/common";
import { z } from "zod";

import { ExpenseBudgetsController } from "@/modules/expenses/expense-budgets.controller";
import { RecurringExpensesController } from "@/modules/expenses/recurring-expenses.controller";
import { VehicleLoansController } from "@/modules/expenses/vehicle-loans.controller";

import {
  asDate,
  type CallRoute,
  defineTool,
  expectedUpdatedAt,
  recordId,
} from "../server/mcp-tool";

const READ = "automate.finance.read";
const WRITE = "automate.finance.write";

const loanId = recordId("loan");
const paymentId = recordId("recurring payment");
const budgetId = recordId("budget");
/** One due date of a recurring payment or a loan's EMI. */
const dueDate = z.iso
  .date()
  .describe("The due date (YYYY-MM-DD) as list_payments_due gives it, not a postponed one");

const getLoan = (args: { id: string }, call: CallRoute) =>
  call(VehicleLoansController, "get", { params: { id: args.id } }, (service, owner) =>
    service.get(owner, args.id),
  );
const getPayment = (args: { id: string }, call: CallRoute) =>
  call(RecurringExpensesController, "get", { params: { id: args.id } }, (service, owner) =>
    service.get(owner, args.id),
  );
const getBudget = (args: { id: string }, call: CallRoute) =>
  call(ExpenseBudgetsController, "get", { params: { id: args.id } }, (service, owner) =>
    service.get(owner, args.id),
  );

export const financeTools = [
  // ---- loans, EMIs and extra payments
  defineTool({
    name: "list_loans",
    title: "Loans",
    description:
      "Vehicle loans with their position today: outstanding, EMI, next EMI, end date, rate changes and bank balances. A vehicle shared with this person needs its vehicleId.",
    scope: READ,
    kind: "read",
    input: vehicleLoanListQuerySchema,
    run: (query, call) =>
      call(VehicleLoansController, "list", { query }, (service, owner) =>
        service.list(owner, query),
      ),
  }),
  defineTool({
    name: "get_loan",
    title: "One loan",
    description:
      "One loan with its position today, rate changes and bank balances. recurringId is its EMI schedule's id, used to record EMIs.",
    scope: READ,
    kind: "read",
    input: z.object({ id: loanId }),
    run: getLoan,
  }),
  defineTool({
    name: "create_loan",
    title: "Add a loan",
    description:
      "Add a vehicle loan; its EMI schedule is made by itself. annualRate is % a year, tenureMonths counts from firstEmiDate, and money is a decimal string. EMIs due before today count as already paid. Set loan.id to a new UUID and send the same one when retrying, so it's saved once.",
    scope: WRITE,
    kind: "create",
    input: z.object({ loan: createVehicleLoanSchema.strict() }),
    run: ({ loan }, call) =>
      call(VehicleLoansController, "create", { body: loan }, (service, owner) =>
        service.create(owner, loan),
      ),
  }),
  defineTool({
    name: "update_loan",
    title: "Change a loan",
    description:
      "Change a loan's terms, its planned monthly extra (extraMonthly with extraFrom) or what an extra payment does (prepaymentEffect: REDUCE_TENURE ends it sooner, REDUCE_EMI lowers the EMI). Send only the fields that change; null clears one.",
    scope: WRITE,
    kind: "update",
    input: z.object({ id: loanId, changes: updateVehicleLoanSchema.strict(), expectedUpdatedAt }),
    run: ({ id, changes, expectedUpdatedAt: seen }, call) =>
      call(VehicleLoansController, "update", { params: { id }, body: changes }, (service, owner) =>
        service.update(owner, id, changes, asDate(seen)),
      ),
  }),
  defineTool({
    name: "delete_loan",
    title: "Delete a loan",
    description:
      "Delete a loan with its EMI schedule, rate changes and bank balances for good, after the person confirms. Payments already recorded stay as expenses.",
    scope: WRITE,
    kind: "delete",
    input: z.object({ id: loanId, expectedUpdatedAt }),
    confirm: async (args, call) => {
      const item = await getLoan(args, call);
      return `Delete the ${item.lender} loan of ${item.principal} (${item.outstanding} outstanding), with its EMI schedule? Recorded payments stay as expenses.`;
    },
    run: ({ id, expectedUpdatedAt: seen }, call) =>
      call(VehicleLoansController, "remove", { params: { id } }, (service, owner) =>
        service.remove(owner, id, asDate(seen)),
      ),
  }),
  defineTool({
    name: "get_loan_progress",
    title: "Loan progress",
    description:
      "A loan as repaid beside its original plan: interest paid and still projected, and what extra payments saved so far and are projected to save. Projected figures are estimates; say so.",
    scope: READ,
    kind: "read",
    input: z.object({ id: loanId }),
    run: ({ id }, call) =>
      call(VehicleLoansController, "progress", { params: { id } }, (service, owner) =>
        service.progress(owner, id),
      ),
  }),
  defineTool({
    name: "get_loan_schedule",
    title: "Loan schedule",
    description:
      "A loan's EMIs one by one: principal, interest, extra, balance and whether each is paid.",
    scope: READ,
    kind: "read",
    input: paginationQuerySchema.safeExtend({ id: loanId }),
    run: ({ id, ...query }, call) =>
      call(VehicleLoansController, "schedule", { params: { id }, query }, (service, owner) =>
        service.schedule(owner, id, query),
      ),
  }),
  defineTool({
    name: "list_loan_payments",
    title: "Loan payments",
    description:
      "What was paid towards a loan, a day at a time, newest first; type EMI or EXTRA narrows it. Each entry is an expense: change or delete it by its expenseId with update_vehicle_expense or delete_vehicle_expense.",
    scope: READ,
    kind: "read",
    input: loanPaymentsQuerySchema.safeExtend({ id: loanId }),
    run: ({ id, ...query }, call) =>
      call(VehicleLoansController, "payments", { params: { id }, query }, (service, owner) =>
        service.payments(owner, id, query),
      ),
  }),
  defineTool({
    name: "simulate_loan_extra_payment",
    title: "What if you paid extra",
    description:
      "What a monthly extra, a one-time extra or both would do to a loan: new end date, months and interest saved. Saves nothing.",
    scope: READ,
    kind: "read",
    input: loanSimulationQuerySchema.safeExtend({ id: loanId }),
    run: ({ id, ...query }, call) =>
      call(VehicleLoansController, "simulate", { params: { id }, query }, (service, owner) =>
        service.simulate(owner, id, query),
      ),
  }),
  defineTool({
    name: "record_loan_extra_payment",
    title: "Record an extra loan payment",
    description:
      "Record extra principal already paid towards a loan, apart from an EMI; it can't be more than what's outstanding. For an extra paid with an EMI, use extraPrincipal in record_payment instead. Set payment.id to a new UUID and send the same one when retrying, so it's saved once.",
    scope: WRITE,
    kind: "create",
    input: z.object({ id: loanId, payment: loanExtraPaymentSchema.strict() }),
    run: ({ id, payment }, call) =>
      call(
        VehicleLoansController,
        "recordExtra",
        { params: { id }, body: payment },
        (service, owner) => service.recordExtra(owner, id, payment),
      ),
  }),
  defineTool({
    name: "add_loan_rate_change",
    title: "Add a loan rate change",
    description:
      "Record a new interest rate on a reducing-balance loan from a date. keepEmi true moves the end date, false changes the EMI. Set rateChange.id to a new UUID and send the same one when retrying, so it's saved once.",
    scope: WRITE,
    kind: "create",
    input: z.object({ id: loanId, rateChange: loanRateChangeSchema.strict() }),
    run: ({ id, rateChange }, call) =>
      call(
        VehicleLoansController,
        "addRateChange",
        { params: { id }, body: rateChange },
        (service, owner) => service.addRateChange(owner, id, rateChange),
      ),
  }),
  defineTool({
    name: "add_loan_bank_balance",
    title: "Match the bank's balance",
    description:
      "Record the outstanding principal from the lender's statement. The schedule carries on from it and no payment changes. Set statement.id to a new UUID and send the same one when retrying, so it's saved once.",
    scope: WRITE,
    kind: "create",
    input: z.object({ id: loanId, statement: loanStatementSchema.strict() }),
    run: ({ id, statement }, call) =>
      call(
        VehicleLoansController,
        "addStatement",
        { params: { id }, body: statement },
        (service, owner) => service.addStatement(owner, id, statement),
      ),
  }),
  defineTool({
    name: "delete_loan_rate_change",
    title: "Delete a loan rate change",
    description:
      "Delete a loan's rate change for good, after the person confirms. The schedule goes back to the rate before it.",
    scope: WRITE,
    kind: "delete",
    input: z.object({ id: loanId, changeId: recordId("rate change") }),
    confirm: async (args, call) => {
      const loan = await getLoan(args, call);
      const item = loan.rateChanges.find((row) => row.id === args.changeId);
      if (!item) throw new NotFoundException("Rate change not found");
      return `Delete the change to ${item.annualRate}% from ${item.effectiveFrom} on the ${loan.lender} loan?`;
    },
    run: ({ id, changeId }, call) =>
      call(
        VehicleLoansController,
        "removeRateChange",
        { params: { id, changeId } },
        (service, owner) => service.removeRateChange(owner, id, changeId),
      ),
  }),
  defineTool({
    name: "delete_loan_bank_balance",
    title: "Delete a loan bank balance",
    description:
      "Delete a bank balance from a loan for good, after the person confirms. The schedule goes back to the worked-out balance.",
    scope: WRITE,
    kind: "delete",
    input: z.object({ id: loanId, statementId: recordId("bank balance") }),
    confirm: async (args, call) => {
      const loan = await getLoan(args, call);
      const item = loan.statements.find((row) => row.id === args.statementId);
      if (!item) throw new NotFoundException("Bank balance not found");
      return `Delete the bank balance of ${item.outstanding} on ${item.date} from the ${loan.lender} loan?`;
    },
    run: ({ id, statementId }, call) =>
      call(
        VehicleLoansController,
        "removeStatement",
        { params: { id, statementId } },
        (service, owner) => service.removeStatement(owner, id, statementId),
      ),
  }),

  // ---- recurring payments, and recording them and EMIs
  defineTool({
    name: "list_recurring_payments",
    title: "Recurring payments",
    description:
      "Schedules of repeating costs (parking, insurance, subscriptions) and loans' EMIs, with their next due date. A vehicle shared with this person needs its vehicleId.",
    scope: READ,
    kind: "read",
    input: recurringListQuerySchema,
    run: (query, call) =>
      call(RecurringExpensesController, "list", { query }, (service, owner) =>
        service.list(owner, query),
      ),
  }),
  defineTool({
    name: "get_recurring_payment",
    title: "One recurring payment",
    description: "One recurring payment's schedule in full.",
    scope: READ,
    kind: "read",
    input: z.object({ id: paymentId }),
    run: getPayment,
  }),
  defineTool({
    name: "create_recurring_payment",
    title: "Add a recurring payment",
    description:
      "Add a repeating cost: every 1 month, 1 year and so on from startDate. It reminds; it never records a payment by itself. categoryId comes from list_expense_categories, not a finance one: for a loan use create_loan. Set payment.id to a new UUID and send the same one when retrying, so it's saved once.",
    scope: WRITE,
    kind: "create",
    input: z.object({ payment: createRecurringExpenseSchema.strict() }),
    run: ({ payment }, call) =>
      call(RecurringExpensesController, "create", { body: payment }, (service, owner) =>
        service.create(owner, payment),
      ),
  }),
  defineTool({
    name: "update_recurring_payment",
    title: "Change a recurring payment",
    description:
      "Change a recurring payment from now on; recorded payments stay. Send only the fields that change; null clears one. A loan's EMI schedule changes through update_loan.",
    scope: WRITE,
    kind: "update",
    input: z.object({
      id: paymentId,
      changes: updateRecurringExpenseSchema.strict(),
      expectedUpdatedAt,
    }),
    run: ({ id, changes, expectedUpdatedAt: seen }, call) =>
      call(
        RecurringExpensesController,
        "update",
        { params: { id }, body: changes },
        (service, owner) => service.update(owner, id, changes, asDate(seen)),
      ),
  }),
  defineTool({
    name: "delete_recurring_payment",
    title: "Delete a recurring payment",
    description:
      "Delete a recurring payment's schedule for good, after the person confirms. Payments already recorded stay as expenses. To stop it and keep it listed, use set_recurring_payment_status.",
    scope: WRITE,
    kind: "delete",
    input: z.object({ id: paymentId, expectedUpdatedAt }),
    confirm: async (args, call) => {
      const item = await getPayment(args, call);
      return `Delete the recurring payment "${item.title}" of ${item.amount}? Recorded payments stay as expenses.`;
    },
    run: ({ id, expectedUpdatedAt: seen }, call) =>
      call(RecurringExpensesController, "remove", { params: { id } }, (service, owner) =>
        service.remove(owner, id, asDate(seen)),
      ),
  }),
  defineTool({
    name: "set_recurring_payment_status",
    title: "Pause, resume or end a recurring payment",
    description:
      "Pause a recurring payment, resume it from today, or cancel it. Cancelling is final: it can't be resumed.",
    scope: WRITE,
    kind: "update",
    input: z.object({ id: paymentId, action: z.enum(["pause", "resume", "cancel"]) }),
    run: ({ id, action }, call) =>
      call(RecurringExpensesController, action, { params: { id } }, (service, owner) =>
        service[action](owner, id),
      ),
  }),
  defineTool({
    name: "list_payments_due",
    title: "Payments and EMIs due",
    description:
      'Due dates of recurring payments and loan EMIs: view "upcoming" (unpaid, overdue first, then the next 90 days) or "history" (paid and skipped). recurringId narrows it to one schedule.',
    scope: READ,
    kind: "read",
    input: recurringPaymentsQuerySchema,
    run: (query, call) =>
      call(RecurringExpensesController, "payments", { query }, (service, owner) =>
        service.payments(owner, query),
      ),
  }),
  defineTool({
    name: "record_payment",
    title: "Record a payment or EMI",
    description:
      "Record that one due date was paid; its expense is made by itself, once per due date. For a loan's EMI, id is the loan's recurringId and the amount comes from its schedule, so leave amount out; extraPrincipal adds extra principal and chargesAmount late fees. Record only what the person says was paid.",
    scope: WRITE,
    kind: "create",
    input: z.object({ id: paymentId, dueDate, payment: payRecurringSchema.strict() }),
    run: ({ id, dueDate: due, payment }, call) =>
      call(
        RecurringExpensesController,
        "pay",
        { params: { id, dueDate: due }, body: payment },
        (service, owner) => service.pay(owner, id, due, payment),
      ),
  }),
  defineTool({
    name: "skip_payment",
    title: "Skip a due date",
    description:
      "Mark one due date as not paid and not owed. A skipped loan EMI stays owed: its principal and interest carry on.",
    scope: WRITE,
    kind: "update",
    input: z.object({ id: paymentId, dueDate }),
    run: ({ id, dueDate: due }, call) =>
      call(
        RecurringExpensesController,
        "skip",
        { params: { id, dueDate: due } },
        (service, owner) => service.skip(owner, id, due),
      ),
  }),
  defineTool({
    name: "postpone_payment",
    title: "Postpone a due date",
    description: "Move one due date to another day.",
    scope: WRITE,
    kind: "update",
    input: z.object({ id: paymentId, dueDate, to: postponeRecurringSchema.shape.to }),
    run: ({ id, dueDate: due, to }, call) =>
      call(
        RecurringExpensesController,
        "postpone",
        { params: { id, dueDate: due }, body: { to } },
        (service, owner) => service.postpone(owner, id, due, { to }),
      ),
  }),
  defineTool({
    name: "reset_payment",
    title: "Undo a skip or postpone",
    description:
      "Put a skipped or postponed due date back on schedule. A paid one is undone by deleting its expense.",
    scope: WRITE,
    kind: "update",
    input: z.object({ id: paymentId, dueDate }),
    run: ({ id, dueDate: due }, call) =>
      call(
        RecurringExpensesController,
        "reset",
        { params: { id, dueDate: due } },
        (service, owner) => service.reset(owner, id, due),
      ),
  }),

  // ---- budgets
  defineTool({
    name: "list_budgets",
    title: "Budgets",
    description:
      "Spending limits with what's spent and left in the current month or year. A vehicle shared with this person needs its vehicleId.",
    scope: READ,
    kind: "read",
    input: budgetListQuerySchema,
    run: (query, call) =>
      call(ExpenseBudgetsController, "list", { query }, (service, owner) =>
        service.list(owner, query),
      ),
  }),
  defineTool({
    name: "get_budget",
    title: "One budget",
    description: "One budget, with what's spent and left now.",
    scope: READ,
    kind: "read",
    input: z.object({ id: budgetId }),
    run: getBudget,
  }),
  defineTool({
    name: "create_budget",
    title: "Add a budget",
    description:
      "Set a monthly or yearly spending limit for a vehicle, for everything or one main category (categoryId from list_expense_categories). Set budget.id to a new UUID and send the same one when retrying, so it's saved once.",
    scope: WRITE,
    kind: "create",
    input: z.object({ budget: createBudgetSchema.strict() }),
    run: ({ budget }, call) =>
      call(ExpenseBudgetsController, "create", { body: budget }, (service, owner) =>
        service.create(owner, budget),
      ),
  }),
  defineTool({
    name: "update_budget",
    title: "Change a budget",
    description:
      "Change a budget's limit, period or alert. Send only the fields that change. The vehicle and category can't change: add another budget.",
    scope: WRITE,
    kind: "update",
    input: z.object({ id: budgetId, changes: updateBudgetSchema.strict(), expectedUpdatedAt }),
    run: ({ id, changes, expectedUpdatedAt: seen }, call) =>
      call(
        ExpenseBudgetsController,
        "update",
        { params: { id }, body: changes },
        (service, owner) => service.update(owner, id, changes, asDate(seen)),
      ),
  }),
  defineTool({
    name: "delete_budget",
    title: "Delete a budget",
    description: "Delete a budget for good, after the person confirms. No expense changes.",
    scope: WRITE,
    kind: "delete",
    input: z.object({ id: budgetId, expectedUpdatedAt }),
    confirm: async (args, call) => {
      const item = await getBudget(args, call);
      return `Delete the ${item.period === "MONTH" ? "monthly" : "yearly"} budget of ${item.amount} for ${item.category?.name ?? "all spending"}?`;
    },
    run: ({ id, expectedUpdatedAt: seen }, call) =>
      call(ExpenseBudgetsController, "remove", { params: { id } }, (service, owner) =>
        service.remove(owner, id, asDate(seen)),
      ),
  }),
];
