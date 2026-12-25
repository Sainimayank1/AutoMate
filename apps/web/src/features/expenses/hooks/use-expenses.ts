import type {
  CreateExpenseCategoryValues,
  CreateExpenseValues,
  CreateRefundValues,
  ExpenseDetail,
  OwnershipQuery,
  UpdateExpenseCategoryValues,
  UpdateExpenseValues,
} from "@automate/shared";
import { expenseListQuerySchema, filterExpenses, pageOf } from "@automate/shared";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { dashboardKeys } from "@/features/dashboard/hooks/use-dashboard";
import {
  type ExpenseListParams,
  expenseService,
} from "@/features/expenses/services/expense-service";
import { vehicleKeys } from "@/features/garage/hooks/use-vehicles";
import { maintenanceKeys } from "@/features/maintenance/hooks/maintenance-keys";
import { useSharedVehicleId } from "@/hooks/use-can";
import { answerFrom, offlineCopyQuery } from "@/lib/offline/local-lists";
import { answer, DELETED_ON_DEVICE, keptOnDevice } from "@/lib/offline/save";

export const expenseKeys = {
  all: ["expenses"] as const,
  lists: () => ["expenses", "list"] as const,
  list: (params: ExpenseListParams) => ["expenses", "list", params] as const,
  summary: (vehicleId: string | undefined) => ["expenses", "summary", vehicleId ?? "all"] as const,
  trend: (vehicleId: string | undefined) => ["expenses", "trend", vehicleId ?? "all"] as const,
  ownership: (query: OwnershipQuery) => ["expenses", "ownership", query] as const,
  insights: (vehicleId: string) => ["expenses", "insights", vehicleId] as const,
  report: (query: OwnershipQuery) => ["expenses", "report", query] as const,
  detail: (id: string) => ["expenses", "detail", id] as const,
  categories: ["expense-categories"] as const,
};

/** One page of expenses for the filters; paging keeps the last page on screen until the next arrives. */
/** Every expense of the account's, kept for filtering offline (warm-up). */
export const expensesCopyQuery = () =>
  offlineCopyQuery(["expenses"], (page) => expenseService.list(page));

export function useExpenses(params: ExpenseListParams, { enabled = true } = {}) {
  return useQuery({
    queryKey: expenseKeys.list(params),
    queryFn: () => expenseService.list(params),
    meta: {
      offline: answerFrom(expensesCopyQuery(), (rows) => {
        const query = expenseListQuerySchema.parse(params);
        return pageOf(filterExpenses(rows, query), query);
      }),
    },
    enabled,
    placeholderData: (previous) => previous,
  });
}

/** Every page for the current filters, for the CSV export. */
export function useExportExpenses() {
  return useMutation({ mutationFn: (params: ExpenseListParams) => expenseService.listAll(params) });
}

/** The Overview figures; under `expenseKeys.all`, so every expense or fuel write refreshes them. */
export const expenseSummaryQuery = (vehicleId: string | undefined) =>
  queryOptions({
    queryKey: expenseKeys.summary(vehicleId),
    queryFn: () => expenseService.summary({ vehicleId }),
  });

export function useExpenseSummary(vehicleId: string | undefined, { enabled = true } = {}) {
  return useQuery({ ...expenseSummaryQuery(vehicleId), enabled });
}

export const expenseTrendQuery = (vehicleId: string | undefined) =>
  queryOptions({
    queryKey: expenseKeys.trend(vehicleId),
    queryFn: () => expenseService.trend({ vehicleId }),
  });

export function useExpenseTrend(vehicleId: string | undefined, { enabled = true } = {}) {
  return useQuery({ ...expenseTrendQuery(vehicleId), enabled });
}

export function useExpenseInsights(vehicleId: string | undefined) {
  return useQuery({
    queryKey: expenseKeys.insights(vehicleId!),
    queryFn: () => expenseService.insights({ vehicleId: vehicleId! }),
    enabled: !!vehicleId,
  });
}

/** Every expense for some filters at once (the printable report's transactions). */
export function useAllExpenses(params: ExpenseListParams | undefined) {
  return useQuery({
    queryKey: ["expenses", "all-rows", params] as const,
    queryFn: () => expenseService.listAll(params!),
    enabled: !!params,
  });
}

export function useExpenseReport(query: OwnershipQuery | undefined) {
  return useQuery({
    queryKey: expenseKeys.report(query!),
    queryFn: () => expenseService.report(query!),
    enabled: !!query,
    placeholderData: (previous) => previous,
  });
}

/** Checks a CSV; the dialog shows its errors itself. */
export function usePreviewImport() {
  return useMutation({ mutationFn: expenseService.previewImport, onError: () => {} });
}

export function useImportExpenses() {
  const sync = useSyncExpenses();
  return useMutation({
    mutationFn: expenseService.import,
    onSuccess: async ({ imported }) => {
      await sync();
      toast.success(`${imported} expense${imported === 1 ? "" : "s"} imported.`);
    },
    onError: () => {},
  });
}

export function useOwnershipCost(query: OwnershipQuery | undefined) {
  return useQuery({
    queryKey: expenseKeys.ownership(query!),
    queryFn: () => expenseService.ownership(query!),
    enabled: !!query,
    placeholderData: (previous) => previous,
  });
}

export function useExpense(id: string | undefined) {
  return useQuery({
    queryKey: expenseKeys.detail(id ?? ""),
    queryFn: () => expenseService.get(id!),
    enabled: !!id,
  });
}

/** The whole category tree, disabled ones included (pickers hide them). */
export const expenseCategoriesQuery = (sharedVehicleId?: string) =>
  queryOptions({
    queryKey: [...expenseKeys.categories, ...(sharedVehicleId ? [sharedVehicleId] : [])],
    queryFn: () => expenseService.categories(sharedVehicleId),
    staleTime: 5 * 60 * 1000,
  });

/** Yours, or with someone else's vehicle, its owner's. */
export function useExpenseCategories(vehicleId?: string) {
  return useQuery(expenseCategoriesQuery(useSharedVehicleId(vehicleId)));
}

/**
 * After any expense write: every list, detail and category count may change, and an odometer
 * reading may have raised a vehicle's.
 */
export function useSyncExpenses() {
  const queryClient = useQueryClient();
  return (deletedId?: string) =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: expenseKeys.all,
        // A deleted expense's open details would refetch into a 404.
        predicate: (query) => !(query.queryKey[1] === "detail" && query.queryKey[2] === deletedId),
      }),
      queryClient.invalidateQueries({ queryKey: expenseKeys.categories }),
      queryClient.invalidateQueries({ queryKey: vehicleKeys.all }),
      queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
      // Maintenance spending comes from expenses; readings move due by distance.
      queryClient.invalidateQueries({ queryKey: maintenanceKeys.all }),
    ]);
}

// Forms show errors inline (applyServerErrors), so these opt out of the global error toast.
const handledByForm = () => {};

export function useCreateExpense() {
  const sync = useSyncExpenses();
  return useMutation({
    mutationFn: async (values: CreateExpenseValues) => answer(await expenseService.create(values)),
    onSuccess: async (expense) => {
      if (keptOnDevice(expense)) return;
      await sync();
      toast.success("Expense saved.");
    },
    onError: handledByForm,
  });
}

export function useUpdateExpense(id: string) {
  const sync = useSyncExpenses();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (values: UpdateExpenseValues) =>
      answer(
        await expenseService.update(
          id,
          values,
          queryClient.getQueryData<ExpenseDetail>(expenseKeys.detail(id)),
        ),
      ),
    onSuccess: async (expense) => {
      if (keptOnDevice(expense)) return;
      await sync();
      toast.success("Expense updated.");
    },
    onError: handledByForm,
  });
}

export function useDeleteExpense() {
  const sync = useSyncExpenses();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) =>
      answer(
        await expenseService.remove(
          id,
          queryClient.getQueryData<ExpenseDetail>(expenseKeys.detail(id)),
        ),
      ),
    onSuccess: async (result, id) => {
      if (keptOnDevice(result, DELETED_ON_DEVICE)) return;
      await sync(id);
      toast.success("Expense deleted.");
    },
  });
}

export function useRefundExpense(id: string) {
  const sync = useSyncExpenses();
  return useMutation({
    mutationFn: async (values: CreateRefundValues) =>
      answer(await expenseService.refund(id, values)),
    onSuccess: async (saved) => {
      if (keptOnDevice(saved)) return;
      await sync();
      toast.success("Refund recorded.");
    },
    onError: handledByForm,
  });
}

const bulkMessage = (done: number, skipped: number, verb: string, why: string) =>
  `${done} ${done === 1 ? "expense" : "expenses"} ${verb}.` +
  (skipped ? ` ${skipped} skipped (${why}).` : "");

export function useBulkDeleteExpenses() {
  const sync = useSyncExpenses();
  return useMutation({
    mutationFn: async (ids: string[]) => answer(await expenseService.bulkDelete(ids)),
    onSuccess: async (result) => {
      if (keptOnDevice(result, DELETED_ON_DEVICE)) return;
      const { affected, skipped } = result;
      await sync();
      toast.success(
        bulkMessage(affected, skipped, "deleted", "from other modules or archived vehicles"),
      );
    },
  });
}

export function useBulkRecategoriseExpenses() {
  const sync = useSyncExpenses();
  return useMutation({
    mutationFn: async (data: Parameters<typeof expenseService.bulkRecategorise>[0]) =>
      answer(await expenseService.bulkRecategorise(data)),
    onSuccess: async (result) => {
      if (keptOnDevice(result)) return;
      const { affected, skipped } = result;
      await sync();
      toast.success(
        bulkMessage(
          affected,
          skipped,
          "moved",
          "loan payments, refunds, or from other modules or archived vehicles",
        ),
      );
    },
  });
}

function useSyncCategories() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: expenseKeys.categories });
}

export function useCreateExpenseCategory() {
  const sync = useSyncCategories();
  return useMutation({
    mutationFn: (values: CreateExpenseCategoryValues) => expenseService.createCategory(values),
    onSuccess: async (category) => {
      if (keptOnDevice(category)) return;
      await sync();
      toast.success(`"${category.name}" added.`);
    },
    onError: handledByForm,
  });
}

export function useUpdateExpenseCategory() {
  // Expenses carry their category's name and icon: refresh them too.
  const sync = useSyncExpenses();
  return useMutation({
    mutationFn: ({ id, values }: { id: string; values: UpdateExpenseCategoryValues }) =>
      expenseService.updateCategory(id, values),
    onSuccess: async (category) => {
      if (keptOnDevice(category)) return;
      await sync();
    },
    onError: handledByForm,
  });
}

export function useDeleteExpenseCategory() {
  const sync = useSyncCategories();
  return useMutation({
    mutationFn: expenseService.removeCategory,
    onSuccess: async (result) => {
      if (keptOnDevice(result, DELETED_ON_DEVICE)) return;
      await sync();
      toast.success("Category deleted.");
    },
  });
}
