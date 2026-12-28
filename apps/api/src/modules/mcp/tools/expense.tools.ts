import {
  createExpenseSchema,
  expenseCategoryListQuerySchema,
  expenseInsightsQuerySchema,
  expenseListQuerySchema,
  expenseSummaryQuerySchema,
  ownershipQuerySchema,
  updateExpenseSchema,
} from "@automate/shared";
import { z } from "zod";

import { ExpenseCategoriesController } from "@/modules/expenses/expense-categories.controller";
import { ExpensesController } from "@/modules/expenses/expenses.controller";

import {
  asDate,
  type CallRoute,
  defineTool,
  expectedUpdatedAt,
  recordId,
} from "../server/mcp-tool";

const id = recordId("expense");

const getExpense = (args: { id: string }, call: CallRoute) =>
  call(ExpensesController, "get", { params: { id: args.id } }, (expenses, owner) =>
    expenses.get(owner, args.id),
  );

export const expenseTools = [
  defineTool({
    name: "list_vehicle_expenses",
    title: "List expenses",
    description:
      "Expenses with filters (vehicle, dates, category, amount, search) and sorting. A vehicle shared with this person needs its vehicleId; without one, only their own vehicles are listed.",
    scope: "automate.expenses.read",
    kind: "read",
    input: expenseListQuerySchema,
    run: (query, call) =>
      call(ExpensesController, "list", { query }, (expenses, owner) => expenses.list(owner, query)),
  }),
  defineTool({
    name: "get_expense_details",
    title: "One expense",
    description: "One expense in full.",
    scope: "automate.expenses.read",
    kind: "read",
    input: z.object({ id }),
    run: getExpense,
  }),
  defineTool({
    name: "get_expense_summary",
    title: "Expense summary",
    description:
      "Spending this month and this year, by category, for one vehicle or all of the person's own.",
    scope: "automate.expenses.read",
    kind: "read",
    input: expenseSummaryQuerySchema,
    run: (query, call) =>
      call(ExpensesController, "summary", { query }, (expenses, owner) =>
        expenses.summary(owner, query),
      ),
  }),
  defineTool({
    name: "get_monthly_expense_summary",
    title: "Spending by month",
    description:
      "Spending in each of the last 12 months by group, each beside the same month a year earlier.",
    scope: "automate.expenses.read",
    kind: "read",
    input: expenseSummaryQuerySchema,
    run: (query, call) =>
      call(ExpensesController, "trend", { query }, (expenses, owner) =>
        expenses.trend(owner, query),
      ),
  }),
  defineTool({
    name: "get_vehicle_ownership_cost",
    title: "Cost of ownership",
    description:
      "What a vehicle costs over a period: running, ownership and financing costs, and cost per km.",
    scope: "automate.expenses.read",
    kind: "read",
    input: ownershipQuerySchema,
    run: (query, call) =>
      call(ExpensesController, "ownership", { query }, (expenses, owner) =>
        expenses.ownership(owner, query),
      ),
  }),
  defineTool({
    name: "get_expense_insights",
    title: "Expense findings",
    description: "Findings worked out from a vehicle's expenses, such as unusual spending.",
    scope: "automate.expenses.read",
    kind: "read",
    input: expenseInsightsQuerySchema,
    run: (query, call) =>
      call(ExpensesController, "insights", { query }, (expenses, owner) =>
        expenses.insights(owner, query),
      ),
  }),
  defineTool({
    name: "list_expense_categories",
    title: "Expense categories",
    description:
      "The categories and subcategories an expense can have. Their ids are needed to add an expense; name the vehicle when it's a shared one.",
    scope: "automate.expenses.read",
    kind: "read",
    input: expenseCategoryListQuerySchema,
    run: (query, call) =>
      call(ExpenseCategoriesController, "list", { query }, (categories, owner) =>
        categories.list(owner, query),
      ),
  }),
  defineTool({
    name: "create_vehicle_expense",
    title: "Add an expense",
    description:
      'Add an expense. allocation says which vehicle, e.g. {"mode":"single","vehicleId":"…"}; categoryId comes from list_expense_categories. Fill-ups go through create_fuel_record and workshop visits through create_maintenance_record instead: they make their own expense. Set expense.id to a new UUID and send the same one when retrying.',
    scope: "automate.expenses.write",
    kind: "create",
    input: z.object({ expense: createExpenseSchema.strict() }),
    run: ({ expense }, call) =>
      call(ExpensesController, "create", { body: expense }, (expenses, owner) =>
        expenses.create(owner, expense),
      ),
  }),
  defineTool({
    name: "update_vehicle_expense",
    title: "Change an expense",
    description: "Change an expense. Send only the fields that change; null clears one.",
    scope: "automate.expenses.write",
    kind: "update",
    input: z.object({ id, changes: updateExpenseSchema.strict(), expectedUpdatedAt }),
    run: ({ id: expense, changes, expectedUpdatedAt: seen }, call) =>
      call(
        ExpensesController,
        "update",
        { params: { id: expense }, body: changes },
        (expenses, owner) => expenses.update(owner, expense, changes, asDate(seen)),
      ),
  }),
  defineTool({
    name: "delete_vehicle_expense",
    title: "Delete an expense",
    description: "Delete an expense for good, after the person confirms.",
    scope: "automate.expenses.write",
    kind: "delete",
    input: z.object({ id, expectedUpdatedAt }),
    confirm: async (args, call) => {
      const expense = await getExpense(args, call);
      return `Delete the expense "${expense.title}" of ${expense.date}, amount ${expense.amount}?`;
    },
    run: ({ id: expense, expectedUpdatedAt: seen }, call) =>
      call(ExpensesController, "remove", { params: { id: expense } }, (expenses, owner) =>
        expenses.remove(owner, expense, asDate(seen)),
      ),
  }),
];
