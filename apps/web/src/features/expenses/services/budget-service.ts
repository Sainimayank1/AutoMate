import {
  type Budget,
  type BudgetListQuery,
  type CreateBudgetValues,
  updateBudgetSchema,
  type UpdateBudgetValues,
} from "@automate/shared";

import { requestAllPages } from "@/lib/api-client";
import { answer, editable, saveCreate, saveDelete, saveEdit, seenIn } from "@/lib/offline/save";

/** How a queued budget is listed in "Waiting to sync"; `id` for one that exists. */
const budget = (vehicleId: string | undefined, id?: string) => ({
  entity: "budget",
  url: id ? `/expense-budgets/${id}` : "/expense-budgets",
  label: "Budget",
  refs: vehicleId ? [vehicleId] : [],
});
const seen = (id: string) => seenIn<Budget>(["expenses", "budgets"], id);

/** Budgets (Expenses phase 5): spending against each limit comes worked out from the API. */
export const budgetService = {
  /** A handful per vehicle (one per category at most): read whole for the summary counts. */
  all: (params: Pick<BudgetListQuery, "vehicleId">) =>
    requestAllPages<Budget>({ url: "/expense-budgets", params }),
  /** They wait on the device when the API doesn't answer (offline.md §8): null then. */
  create: async (values: CreateBudgetValues) =>
    answer(await saveCreate<Budget>(budget(values.vehicleId), values)),
  update: async (id: string, values: UpdateBudgetValues) =>
    answer(await saveEdit<Budget>({ ...budget(seen(id)?.vehicleId, id), id }, values, seen(id))),
  remove: async (id: string) =>
    answer(
      await saveDelete(
        { ...budget(seen(id)?.vehicleId, id), id },
        seen(id),
        editable(updateBudgetSchema),
      ),
    ),
};
