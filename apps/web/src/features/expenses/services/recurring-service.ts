import type {
  CreateRecurringExpenseValues,
  CreateVehicleLoanValues,
  LoanExtraPaymentValues,
  LoanPayment,
  LoanPaymentsQuery,
  LoanProgress,
  LoanRateChangeValues,
  LoanScheduleRow,
  LoanSimulation,
  LoanSimulationQuery,
  LoanStatementValues,
  PayRecurringValues,
  RecurringExpense,
  RecurringListQuery,
  RecurringPayment,
  RecurringPaymentsQuery,
  UpdateRecurringExpenseValues,
  UpdateVehicleLoanValues,
  VehicleLoan,
  VehicleLoanListQuery,
} from "@automate/shared";
import { updateRecurringExpenseSchema, updateVehicleLoanSchema } from "@automate/shared";

import { request, requestAllPages, requestPage } from "@/lib/api-client";
import {
  answer,
  editable,
  saveAction,
  saveCreate,
  saveDelete,
  saveEdit,
  seenIn,
  type Target,
} from "@/lib/offline/save";

const RECURRING = "/recurring-expenses";
const LOANS = "/vehicle-loans";

/** How a queued schedule or loan is listed in "Waiting to sync"; `id` for one that exists. */
const schedule = (title: string | undefined, vehicleId: string | undefined, id?: string) => ({
  entity: "recurring",
  url: id ? `${RECURRING}/${id}` : RECURRING,
  label: title ?? "Recurring payment",
  refs: vehicleId ? [vehicleId] : [],
});
const loanTarget = (lender: string | undefined, vehicleId: string | undefined, id?: string) => ({
  entity: "loan",
  url: id ? `${LOANS}/${id}` : LOANS,
  label: lender ? `Loan · ${lender}` : "Loan",
  refs: vehicleId ? [vehicleId] : [],
});
const seenSchedule = (id: string) => seenIn<RecurringExpense>(["expenses", "recurring"], id);
const seenLoan = (id: string) =>
  seenIn<VehicleLoan>(["expenses", "loan"], id) ?? seenIn<VehicleLoan>(["expenses", "loans"], id);

/** A record kept under its loan, in "Waiting to sync". */
const onLoan = (id: string, entity: string, path: string, label: string): Target => {
  const seen = seenLoan(id);
  return {
    ...loanTarget(seen?.lender, seen?.vehicleId, id),
    entity,
    url: `${LOANS}/${id}/${path}`,
    label: `${label} · ${seen?.lender ?? "Loan"}`,
    refs: [id],
  };
};

/** An action on one due date (pay, skip, postpone), queued under its schedule. */
const onDueDate = (
  id: string,
  dueDate: string,
  verb: string,
  path: string,
): Target & { id: string } => {
  const seen = seenSchedule(id);
  return {
    ...schedule(seen?.title, seen?.vehicleId, id),
    id,
    url: `${RECURRING}/${id}/payments/${dueDate}/${path}`,
    label: `${seen?.title ?? "Payment"} · ${dueDate.split("-").reverse().join("/")}`,
    verb,
  };
};

/** Recurring payments and vehicle loans (Expenses phase 4). Paying records an expense, once. */
export const recurringService = {
  list: (params: Partial<RecurringListQuery>) =>
    requestPage<RecurringExpense>({ url: "/recurring-expenses", params }),
  get: (id: string) => request<RecurringExpense>({ url: `/recurring-expenses/${id}` }),
  // Writes wait on the device when the API doesn't answer (offline.md §8): null then.
  create: async (values: CreateRecurringExpenseValues) =>
    answer(await saveCreate<RecurringExpense>(schedule(values.title, values.vehicleId), values)),
  update: async (id: string, values: UpdateRecurringExpenseValues) => {
    const seen = seenSchedule(id);
    return answer(
      await saveEdit<RecurringExpense>(
        { ...schedule(values.title ?? seen?.title, seen?.vehicleId, id), id },
        values,
        seen,
      ),
    );
  },
  remove: async (id: string) => {
    const seen = seenSchedule(id);
    return answer(
      await saveDelete(
        { ...schedule(seen?.title, seen?.vehicleId, id), id },
        seen,
        editable(updateRecurringExpenseSchema),
      ),
    );
  },
  /** Pausing, resuming or cancelling twice changes nothing more, so it needs no version. */
  setStatus: async (id: string, action: "pause" | "resume" | "cancel") => {
    const seen = seenSchedule(id);
    return answer(
      await saveAction<RecurringExpense>({
        ...schedule(seen?.title, seen?.vehicleId, id),
        id,
        url: `${RECURRING}/${id}/${action}`,
        verb: { pause: "Paused", resume: "Resumed", cancel: "Cancelled" }[action],
      }),
    );
  },

  payments: (params: Partial<RecurringPaymentsQuery>) =>
    requestPage<RecurringPayment>({ url: "/recurring-expenses/payments", params }),
  // Paying, skipping or moving a due date twice is recorded once on the server.
  pay: async (id: string, dueDate: string, values: PayRecurringValues) =>
    answer(
      await saveAction<RecurringPayment>(onDueDate(id, dueDate, "Paid", "pay"), { ...values }),
    ),
  skip: async (id: string, dueDate: string) =>
    answer(await saveAction<RecurringPayment>(onDueDate(id, dueDate, "Skipped", "skip"))),
  postpone: async (id: string, dueDate: string, to: string) =>
    answer(
      await saveAction<RecurringPayment>(onDueDate(id, dueDate, "Postponed", "postpone"), { to }),
    ),
  /** Back on schedule: a DELETE of the due date's skip or move; gone already is done. */
  reset: async (id: string, dueDate: string) => {
    const { id: _id, url, ...target } = onDueDate(id, dueDate, "Back on schedule", "");
    return answer(
      await saveDelete({
        ...target,
        id: `${id}:${dueDate}`,
        url: url.replace(/\/$/, ""),
        refs: [...(target.refs ?? []), id],
      }),
    );
  },

  loans: (params: Partial<VehicleLoanListQuery>) =>
    requestPage<VehicleLoan>({ url: "/vehicle-loans", params }),
  /** Every loan of a vehicle (a short list): the expense form's loan picker. */
  allLoans: (vehicleId: string) =>
    requestAllPages<VehicleLoan>({ url: "/vehicle-loans", params: { vehicleId } }),
  loan: (id: string) => request<VehicleLoan>({ url: `/vehicle-loans/${id}` }),
  schedule: (id: string, page: number, pageSize: number) =>
    requestPage<LoanScheduleRow>({
      url: `/vehicle-loans/${id}/schedule`,
      params: { page, pageSize },
    }),
  progress: (id: string) => request<LoanProgress>({ url: `/vehicle-loans/${id}/progress` }),
  loanPayments: (id: string, params: Partial<LoanPaymentsQuery>) =>
    requestPage<LoanPayment>({ url: `/vehicle-loans/${id}/payments`, params }),
  simulate: (id: string, params: LoanSimulationQuery) =>
    request<LoanSimulation>({ url: `/vehicle-loans/${id}/simulation`, params }),
  /** An extra payment or a bank balance: created with its own client id, under its loan. */
  addExtra: async (id: string, values: LoanExtraPaymentValues) =>
    answer(
      await saveCreate<VehicleLoan>(
        onLoan(id, "loan-payment", "payments", "Extra payment"),
        values,
      ),
    ),
  addStatement: async (id: string, values: LoanStatementValues) =>
    answer(
      await saveCreate<VehicleLoan>(
        onLoan(id, "loan-statement", "statements", "Bank balance"),
        values,
      ),
    ),
  removeStatement: async (id: string, statementId: string) =>
    answer(
      await saveDelete({
        ...onLoan(id, "loan-statement", `statements/${statementId}`, "Bank balance"),
        id: statementId,
      }),
    ),
  createLoan: async (values: CreateVehicleLoanValues) =>
    answer(await saveCreate<VehicleLoan>(loanTarget(values.lender, values.vehicleId), values)),
  updateLoan: async (id: string, values: UpdateVehicleLoanValues) => {
    const seen = seenLoan(id);
    return answer(
      await saveEdit<VehicleLoan>(
        { ...loanTarget(values.lender ?? seen?.lender, seen?.vehicleId, id), id },
        values,
        seen,
      ),
    );
  },
  removeLoan: async (id: string) => {
    const seen = seenLoan(id);
    return answer(
      await saveDelete(
        { ...loanTarget(seen?.lender, seen?.vehicleId, id), id },
        seen,
        editable(updateVehicleLoanSchema),
      ),
    );
  },
  /** A rate change is created with its own client id, under its loan. */
  addRateChange: async (id: string, values: LoanRateChangeValues) => {
    const seen = seenLoan(id);
    return answer(
      await saveCreate<VehicleLoan>(
        {
          ...loanTarget(seen?.lender, seen?.vehicleId, id),
          entity: "rate-change",
          url: `${LOANS}/${id}/rate-changes`,
          label: `Rate change · ${seen?.lender ?? "Loan"}`,
          refs: [id],
        },
        values,
      ),
    );
  },
  removeRateChange: async (id: string, changeId: string) => {
    const seen = seenLoan(id);
    return answer(
      await saveDelete({
        ...loanTarget(seen?.lender, seen?.vehicleId, id),
        entity: "rate-change",
        id: changeId,
        url: `${LOANS}/${id}/rate-changes/${changeId}`,
        label: `Rate change · ${seen?.lender ?? "Loan"}`,
        refs: [id],
      }),
    );
  },
};
