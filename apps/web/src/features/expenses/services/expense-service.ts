import type {
  BulkResult,
  CreateExpenseCategoryValues,
  CreateExpenseValues,
  CreateRefundValues,
  Expense,
  ExpenseCategory,
  ExpenseDetail,
  ExpenseImportPreview,
  ExpenseImportResult,
  ExpenseImportValues,
  ExpenseInsights,
  ExpenseInsightsQuery,
  ExpenseListQuery,
  ExpenseReport,
  ExpenseSummary,
  ExpenseSummaryQuery,
  ExpenseTrend,
  OwnershipCost,
  OwnershipQuery,
  UpdateExpenseCategoryValues,
  UpdateExpenseValues,
} from "@automate/shared";
import { type ExpenseAllocation, updateExpenseSchema } from "@automate/shared";

import { request, requestAllPages, requestPage } from "@/lib/api-client";
import { answer, editable, saveAction, saveCreate, saveDelete, saveEdit } from "@/lib/offline/save";
import { queryClient } from "@/lib/query-client";
import { formatCurrency } from "@/utils/format";

/** How a queued expense is listed in "Waiting to sync": by title, under its vehicles. */
const expense = (title: string | undefined, vehicleIds: string[]) => ({
  entity: "expense",
  url: "/expenses",
  label: title ?? "Expense",
  refs: vehicleIds,
});
const vehiclesOf = (allocation: ExpenseAllocation | undefined, seen?: Expense) =>
  !allocation
    ? seen
      ? [seen.vehicleId]
      : []
    : allocation.mode === "single"
      ? [allocation.vehicleId]
      : allocation.vehicles.map((share) => share.vehicleId);

/** List filters; the API defaults the rest (page 1, newest first, every vehicle). */
export type ExpenseListParams = Partial<ExpenseListQuery>;

/** Expense endpoints. Every call is scoped to the signed-in user by the API. */
/** A change to several expenses at once, listed as one in "Waiting to sync". */
const bulk = (ids: string[], url: string, verb: string) => ({
  entity: "expense",
  id: crypto.randomUUID(),
  url,
  label: `${ids.length} ${ids.length === 1 ? "expense" : "expenses"}`,
  verb,
  refs: ids,
});

/** How a queued custom category is listed in "Waiting to sync"; `id` for one that exists. */
const category = (name: string | undefined, id?: string) => ({
  entity: "category",
  url: id ? `/expense-categories/${id}` : "/expense-categories",
  label: name ? `Category · ${name}` : "Category",
});

/** A category as the device saw it (for its name): top-level ones, or a subcategory. */
function seenCategory(id: string) {
  const tree = queryClient.getQueriesData<ExpenseCategory[]>({ queryKey: ["expense-categories"] });
  for (const [, rows] of tree) {
    for (const row of rows ?? []) {
      if (row.id === id) return row;
      const sub = row.subcategories?.find((item) => item.id === id);
      if (sub) return sub;
    }
  }
  return undefined;
}

export const expenseService = {
  list: (params: ExpenseListParams) => requestPage<Expense>({ url: "/expenses", params }),
  /** Every page for the current filters (CSV export). */
  listAll: (params: ExpenseListParams) => requestAllPages<Expense>({ url: "/expenses", params }),
  /** This month's and year's figures for the Overview (one vehicle, or all when omitted). */
  summary: (params: ExpenseSummaryQuery) =>
    request<ExpenseSummary>({ url: "/expenses/summary", params }),
  /** The last 12 months by chart group, beside the same months a year earlier. */
  trend: (params: ExpenseSummaryQuery) => request<ExpenseTrend>({ url: "/expenses/trend", params }),
  /** Operating, cash outflow and economic ownership cost of one vehicle over a period. */
  /** Budgets past their limit, categories above their usual, duplicates and large one-offs. */
  insights: (params: ExpenseInsightsQuery) =>
    request<ExpenseInsights>({ url: "/expenses/insights", params }),
  /** A CSV checked row by row: counts and the rows that need a look. Nothing is saved. */
  previewImport: (values: ExpenseImportValues) =>
    request<ExpenseImportPreview>({
      method: "POST",
      url: "/expenses/import/preview",
      data: values,
    }),
  import: (values: ExpenseImportValues) =>
    request<ExpenseImportResult>({ method: "POST", url: "/expenses/import", data: values }),
  /** The printable report's figures; its transactions come from `list`. */
  report: (params: OwnershipQuery) => request<ExpenseReport>({ url: "/expenses/report", params }),
  ownership: (params: OwnershipQuery) =>
    request<OwnershipCost>({ url: "/expenses/ownership", params }),
  get: (id: string) => request<ExpenseDetail>({ url: `/expenses/${id}` }),
  /** These three wait on the device when the API doesn't answer (offline.md §7). */
  create: (values: CreateExpenseValues) =>
    saveCreate<ExpenseDetail>(expense(values.title, vehiclesOf(values.allocation)), values),
  /** `seen`: the expense as the page loaded it. */
  update: (id: string, values: UpdateExpenseValues, seen?: Expense) =>
    saveEdit<ExpenseDetail>(
      {
        ...expense(values.title ?? seen?.title, vehiclesOf(values.allocation, seen)),
        id,
        url: `/expenses/${id}`,
      },
      values,
      seen,
    ),
  remove: (id: string, seen?: Expense) =>
    saveDelete(
      { ...expense(seen?.title, seen ? [seen.vehicleId] : []), id, url: `/expenses/${id}` },
      seen,
      editable(updateExpenseSchema),
    ),
  /** Waits on the device too, with its own id: sent again, it's recorded once. */
  refund: (id: string, values: CreateRefundValues) =>
    saveCreate<ExpenseDetail>(
      {
        entity: "expense",
        url: `/expenses/${id}/refunds`,
        label: `Refund · ${formatCurrency(values.amount)}`,
        refs: [id],
      },
      values,
    ),
  // Bulk changes wait too: the API skips what's gone or can't change, so sending twice is safe.
  bulkDelete: (ids: string[]) =>
    saveAction<BulkResult>(bulk(ids, "/expenses/bulk/delete", "Deleted"), { ids }),
  bulkRecategorise: (data: { ids: string[]; categoryId: string; subcategoryId: string | null }) =>
    saveAction<BulkResult>(bulk(data.ids, "/expenses/bulk/category", "Moved"), { ...data }),

  /** Every category (all pages): pickers and the categories tab need the whole tree. */
  categories: (vehicleId?: string) =>
    requestAllPages<ExpenseCategory>({
      url: "/expense-categories",
      params: { includeInactive: true, vehicleId },
    }),
  /** Custom categories wait on the device when the API doesn't answer: null then. */
  createCategory: async (values: CreateExpenseCategoryValues) =>
    answer(await saveCreate<ExpenseCategory>(category(values.name), values)),
  updateCategory: async (id: string, values: UpdateExpenseCategoryValues) => {
    const seen = seenCategory(id);
    // Categories carry no version: an edit replayed later is the last word.
    return answer(
      await saveEdit<ExpenseCategory>({ ...category(values.name ?? seen?.name, id), id }, values),
    );
  },
  removeCategory: async (id: string) => {
    const seen = seenCategory(id);
    return answer(await saveDelete({ ...category(seen?.name, id), id }));
  },
};
