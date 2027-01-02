import {
  type LoanPayment,
  LoanPaymentType,
  type LoanProgress,
  LoanStatus,
  type VehicleLoan,
} from "@automate/shared";
import { format, parseISO } from "date-fns";
import { EllipsisVertical, Pencil, ReceiptIndianRupee, Trash2 } from "lucide-react";
import { Fragment, useState } from "react";
import { Link } from "react-router";

import { Can } from "@/components/common/can";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { Pager } from "@/components/common/pager";
import { Segmented } from "@/components/common/segmented";
import { EmptyState } from "@/components/feedback/empty-state";
import { ErrorState } from "@/components/feedback/error-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { PlannedExtraDialog } from "@/features/expenses/components/loan-dialogs";
import { Figure } from "@/features/expenses/components/loan-savings";
import { LOAN_PAYMENT_LABELS } from "@/features/expenses/constants";
import { useDeleteExpense } from "@/features/expenses/hooks/use-expenses";
import { useLoanPayments, useUpdateLoan } from "@/features/expenses/hooks/use-recurring";
import { months } from "@/features/expenses/utils/expense-helpers";
import { formatCurrency, formatDate } from "@/utils/format";

/** The extra the owner plans with each EMI: an estimate here, a payment only once recorded. */
export function PlannedExtra({
  loan,
  planned,
}: {
  loan: VehicleLoan;
  planned: LoanProgress["planned"];
}) {
  const [editing, setEditing] = useState(false);
  const update = useUpdateLoan(loan.id);
  if (loan.status === LoanStatus.CLOSED) return null;
  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle role="heading" aria-level={2}>
          Planned monthly extra
        </CardTitle>
        <Can to="finance.manage" on={loan.vehicleId}>
          <div className="flex gap-2">
            {loan.extraMonthly && (
              <Button
                variant="ghost"
                size="sm"
                className="max-md:h-10"
                disabled={update.isPending}
                onClick={() => update.mutate({ extraMonthly: null, extraFrom: null })}
              >
                Stop
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              className="max-md:h-10"
              onClick={() => setEditing(true)}
            >
              {loan.extraMonthly ? "Change" : "Plan an extra"}
            </Button>
          </div>
        </Can>
      </CardHeader>
      <CardContent className="text-sm tabular-nums">
        {loan.extraMonthly && loan.extraFrom ? (
          <p>
            {formatCurrency(loan.extraMonthly)} with each EMI from {formatDate(loan.extraFrom)}.{" "}
            <span className="text-muted-foreground">
              {planned &&
                `Kept up, the loan would end ${months(planned.months)} sooner and save another ${formatCurrency(planned.interestSaved)} (projected). `}
              You confirm it each time you record an EMI.
            </span>
          </p>
        ) : (
          <p className="text-muted-foreground">
            None. Paying the same extra every month? Plan it, and it&apos;s filled in whenever you
            record an EMI.
          </p>
        )}
      </CardContent>
      <PlannedExtraDialog loan={loan} open={editing} onOpenChange={setEditing} />
    </Card>
  );
}

const PAGE_SIZE = 12;
type Filter = "all" | "EMI" | "EXTRA";
type Entry = LoanPayment["entries"][number];

/** What was paid towards the loan, a day at a time. Each entry is an expense, edited as one. */
export function LoanPayments({ loan, onAdd }: { loan: VehicleLoan; onAdd?: () => void }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(1);
  const [deleting, setDeleting] = useState<Entry | null>(null);
  const remove = useDeleteExpense();
  const payments = useLoanPayments(loan.id, {
    page,
    pageSize: PAGE_SIZE,
    ...(filter === "all" ? {} : { type: filter }),
  });
  const items = payments.data?.items ?? [];
  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle role="heading" aria-level={2}>
          Payment history
        </CardTitle>
        <Segmented
          aria-label="Show"
          value={filter}
          onChange={(next) => {
            setFilter(next);
            setPage(1);
          }}
          options={[
            { value: "all", label: "All" },
            { value: "EMI", label: "EMIs" },
            { value: "EXTRA", label: "Extra" },
          ]}
        />
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {payments.isError && !payments.data ? (
          <ErrorState
            title="Couldn't load the payments"
            error={payments.error}
            onRetry={() => void payments.refetch()}
          />
        ) : payments.isPending ? (
          <Skeleton className="h-40 rounded-xl" />
        ) : items.length === 0 ? (
          <EmptyState
            icon={ReceiptIndianRupee}
            title={filter === "EXTRA" ? "No extra payments yet" : "No payments recorded yet"}
            description={
              filter === "EXTRA"
                ? "Money paid on top of the EMI goes straight to the principal."
                : "Record an EMI or an extra payment and it's listed here."
            }
            action={
              onAdd && filter !== "EMI" && loan.status === LoanStatus.ACTIVE ? (
                <Button variant="outline" onClick={onAdd}>
                  Record extra payment
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ul className="flex flex-col divide-y">
            {items.map((payment) => (
              <PaymentRow
                key={payment.date}
                payment={payment}
                vehicleId={loan.vehicleId}
                onDelete={setDeleting}
              />
            ))}
          </ul>
        )}
        {(payments.data?.meta.totalPages ?? 0) > 1 && (
          <Pager page={page} pageCount={payments.data!.meta.totalPages} onPageChange={setPage} />
        )}
        {loan.beforeTracking.emis > 0 && (
          <p className="text-xs text-muted-foreground tabular-nums">
            {loan.beforeTracking.emis} EMI{loan.beforeTracking.emis === 1 ? "" : "s"} paid before
            you added the loan {loan.beforeTracking.emis === 1 ? "isn't" : "aren't"} listed.
          </p>
        )}
      </CardContent>
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete ${deleting?.title ?? "this payment"}?`}
        description={
          deleting?.type === LoanPaymentType.EMI
            ? "Its expense goes, and the EMI is unpaid again. The loan's plan follows."
            : "Its expense goes, and the loan's plan is worked out again without it."
        }
        confirmLabel="Delete payment"
        destructive
        onConfirm={async () => {
          if (deleting) await remove.mutateAsync(deleting.expenseId);
          // The last one on a page leaves it empty: back to the first.
          if (items.length === 1) setPage(1);
        }}
      />
    </Card>
  );
}

function PaymentRow({
  payment,
  vehicleId,
  onDelete,
}: {
  payment: LoanPayment;
  vehicleId: string;
  onDelete: (entry: Entry) => void;
}) {
  const day = formatDate(payment.date);
  const notes = payment.entries.flatMap((entry) => (entry.notes ? [entry.notes] : []));
  return (
    <li className="flex items-start gap-3 py-3">
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <time dateTime={payment.date} title={format(parseISO(payment.date), "d MMMM yyyy")}>
            {day}
          </time>
          <Badge variant="outline">{LOAN_PAYMENT_LABELS[payment.type]}</Badge>
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-5">
          <Figure
            label="Total paid"
            value={formatCurrency(payment.total)}
            note={
              Number(payment.charges) > 0 ? `${formatCurrency(payment.charges)} fees` : undefined
            }
          />
          <Figure label="EMI" value={figure(payment.emi)} />
          <Figure label="Extra principal" value={figure(payment.extraPrincipal)} />
          <Figure label="Off the principal" value={figure(payment.principal)} />
          <Figure label="Interest" value={figure(payment.interest)} />
        </dl>
        {notes.length > 0 && <p className="text-xs text-muted-foreground">{notes.join(" · ")}</p>}
      </div>
      <Can to="finance.manage" on={vehicleId}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="max-md:size-10"
              aria-label={`More for the payment of ${day}`}
            >
              <EllipsisVertical />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {payment.entries.map((entry) => (
              <Fragment key={entry.expenseId}>
                <DropdownMenuItem asChild>
                  <Link to={`/expenses/${entry.expenseId}/edit`}>
                    <Pencil />
                    Edit {entry.title}
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onSelect={() => onDelete(entry)}>
                  <Trash2 />
                  Delete {entry.title}
                </DropdownMenuItem>
              </Fragment>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </Can>
    </li>
  );
}

const figure = (value: string) => (Number(value) ? formatCurrency(value) : "—");
