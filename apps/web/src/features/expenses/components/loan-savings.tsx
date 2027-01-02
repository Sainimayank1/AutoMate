import { LoanMethod, type LoanProgress, LoanStatus, type VehicleLoan } from "@automate/shared";
import { format, parseISO } from "date-fns";
import { PiggyBank } from "lucide-react";

import { EmptyState } from "@/components/feedback/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { months } from "@/features/expenses/utils/expense-helpers";
import { formatCurrency } from "@/utils/format";

const monthYear = (date: string) => format(parseISO(date), "MMM yyyy");

/**
 * What the extra payments do: the interest saved so far apart from what's only projected, and the
 * plan as agreed beside the loan as it's being repaid.
 */
export function LoanSavings({
  loan,
  progress,
  onAdd,
}: {
  loan: VehicleLoan;
  progress: LoanProgress;
  /** Left out when your role can't record payments. */
  onAdd?: () => void;
}) {
  const { original, revised, savings, extra, interest, planned, unrecordedEmis } = progress;
  const hasExtra = extra.payments > 0;
  const rows = [
    { label: "EMI", original: formatCurrency(original.emi), yours: formatCurrency(revised.emi) },
    { label: "Number of EMIs", original: original.emis, yours: revised.emis },
    { label: "Ends", original: monthYear(original.endDate), yours: monthYear(revised.endDate) },
    {
      label: "Total interest",
      original: formatCurrency(original.totalInterest),
      yours: formatCurrency(revised.totalInterest),
    },
  ];
  const totals = [
    { label: "Paid so far", value: formatCurrency(loan.repaid.total) },
    { label: "Principal repaid", value: formatCurrency(loan.repaid.principal) },
    { label: "Interest paid", value: formatCurrency(interest.paid) },
    { label: "Interest still to pay (projected)", value: formatCurrency(interest.projected) },
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          What your extra payments do
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {hasExtra ? (
          <div className="flex flex-col gap-4">
            {Number(savings.interest) > 0 ? (
              <p className="font-heading text-xl font-medium tabular-nums md:text-2xl">
                {formatCurrency(savings.interest)} less interest
                {savings.months > 0 && `, ${months(savings.months)} sooner`}
              </p>
            ) : (
              <p className="text-muted-foreground">
                {loan.method === LoanMethod.FLAT
                  ? "A flat-rate loan's interest is fixed at the start, so extra payments end it sooner without lowering the interest."
                  : "No interest saved overall: skipped EMIs or your bank's balance outweigh the extra payments."}
              </p>
            )}
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
              <Figure
                label="Extra principal paid"
                value={formatCurrency(extra.principal)}
                note={`${extra.payments} payment${extra.payments === 1 ? "" : "s"}`}
              />
              <Figure
                label="Saved so far"
                value={formatCurrency(savings.soFar)}
                note="On EMIs already due"
              />
              <Figure
                label="Projected saving"
                value={formatCurrency(savings.projected)}
                note="If you keep paying the EMIs"
              />
              <Figure
                label="Prepayment fees"
                value={formatCurrency(extra.fees)}
                note={
                  Number(extra.fees) > 0
                    ? `${formatCurrency(savings.afterFees)} saved after fees`
                    : "None recorded"
                }
              />
            </dl>
          </div>
        ) : (
          loan.status === LoanStatus.ACTIVE && (
            <EmptyState
              icon={PiggyBank}
              title="No extra payments yet"
              description="Money paid on top of the EMI goes straight to the principal. Record one and see the interest it saves, or try one under What if."
              action={
                onAdd && (
                  <Button variant="outline" onClick={onAdd}>
                    Record extra payment
                  </Button>
                )
              }
            />
          )
        )}

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>
                <span className="sr-only">Figure</span>
              </TableHead>
              <TableHead className="text-right">Original plan</TableHead>
              <TableHead className="text-right">Your loan</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="tabular-nums">
            {rows.map((row) => (
              <TableRow key={row.label}>
                <TableCell className="text-muted-foreground">{row.label}</TableCell>
                <TableCell className="text-right">{row.original}</TableCell>
                <TableCell className="text-right font-medium">{row.yours}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>

        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
          {totals.map((item) => (
            <Figure key={item.label} {...item} />
          ))}
        </dl>

        {(planned || unrecordedEmis > 0) && (
          <div className="flex flex-col gap-1 text-sm text-muted-foreground tabular-nums">
            {planned && (
              <p>
                Planned: with {formatCurrency(planned.monthly)} more each month, it would end in{" "}
                {monthYear(planned.endDate)} and save another{" "}
                {formatCurrency(planned.interestSaved)} of interest. An estimate until you record
                the payments.
              </p>
            )}
            {unrecordedEmis > 0 && (
              <p>
                {unrecordedEmis} past EMI{unrecordedEmis === 1 ? " has" : "s have"} no record here.
                These figures count {unrecordedEmis === 1 ? "it" : "them"} as paid on time.
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
      {note && <dd className="text-xs text-muted-foreground tabular-nums">{note}</dd>}
    </div>
  );
}
