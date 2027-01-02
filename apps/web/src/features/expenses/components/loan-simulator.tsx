import { loanSimulationQuerySchema, LoanStatus, type VehicleLoan } from "@automate/shared";
import { addMonths, format, parseISO } from "date-fns";
import { useEffect, useId, useState } from "react";

import { MoneyInput } from "@/components/common/money-input";
import { ErrorState } from "@/components/feedback/error-state";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SimulationChart } from "@/features/expenses/components/loan-charts";
import { Figure } from "@/features/expenses/components/loan-savings";
import { useLoanSimulation } from "@/features/expenses/hooks/use-recurring";
import { months } from "@/features/expenses/utils/expense-helpers";
import { accountToday } from "@/utils/account-time";
import { formatCurrency } from "@/utils/format";

const monthYear = (date: string) => format(parseISO(date), "MMM yyyy");
const TYPING_MS = 300;

/** This month to the loan's last. */
function startMonths(endDate: string): string[] {
  const list: string[] = [];
  const first = parseISO(`${accountToday().slice(0, 7)}-01`);
  for (let k = 0; k < 600; k++) {
    const month = format(addMonths(first, k), "yyyy-MM");
    if (k > 0 && month > endDate.slice(0, 7)) break;
    list.push(month);
  }
  return list;
}

/** Try an extra payment without recording it: the API works it out and saves nothing. */
export function LoanSimulator({ loan }: { loan: VehicleLoan }) {
  const id = useId();
  const options = startMonths(loan.endDate);
  const [input, setInput] = useState({ monthlyExtra: "2000", oneTime: "", from: options[0]! });
  const [settled, setSettled] = useState(input);
  // Wait for a pause in typing, then ask.
  useEffect(() => {
    const timer = setTimeout(() => setSettled(input), TYPING_MS);
    return () => clearTimeout(timer);
  }, [input]);
  const query = loanSimulationQuerySchema.safeParse(settled);
  const active = loan.status === LoanStatus.ACTIVE;
  const simulation = useLoanSimulation(loan.id, query.success && active ? query.data : null);
  const result = query.success ? simulation.data : undefined;

  if (!active) {
    return (
      <p className="text-sm text-muted-foreground">This loan is closed: nothing left to try.</p>
    );
  }
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card className="self-start">
        <CardHeader className="flex flex-col gap-1">
          <CardTitle role="heading" aria-level={2}>
            What if you paid more?
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            Only a try: nothing here is saved or changes your loan.
          </p>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Field>
            <FieldLabel htmlFor={`${id}-monthly`}>Extra every month</FieldLabel>
            <MoneyInput
              id={`${id}-monthly`}
              value={input.monthlyExtra}
              onChange={(monthlyExtra) => setInput({ ...input, monthlyExtra })}
              placeholder="2000"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-once`}>One-time extra</FieldLabel>
            <MoneyInput
              id={`${id}-once`}
              value={input.oneTime}
              onChange={(oneTime) => setInput({ ...input, oneTime })}
              placeholder="50000"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-from`}>Starting in</FieldLabel>
            <Select value={input.from} onValueChange={(from) => setInput({ ...input, from })}>
              <SelectTrigger id={`${id}-from`} className="h-10 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {options.map((month) => (
                  <SelectItem key={month} value={month}>
                    {monthYear(`${month}-01`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldDescription>The one-time extra is paid in this month too.</FieldDescription>
          </Field>
        </CardContent>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            Your loan with the extra
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-6" aria-live="polite">
          {!query.success ? (
            <p className="text-sm text-muted-foreground">
              Enter a monthly or a one-time extra to see what it would do.
            </p>
          ) : simulation.isError && !result ? (
            <ErrorState
              title="Couldn't work it out"
              error={simulation.error}
              onRetry={() => void simulation.refetch()}
            />
          ) : !result ? (
            <Skeleton className="h-64 rounded-xl" />
          ) : (
            <>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
                <Figure label="Would end" value={monthYear(result.simulated.endDate)} />
                <Figure label="Sooner by" value={months(result.monthsSaved)} />
                <Figure label="Interest saved" value={formatCurrency(result.interestSaved)} />
                <Figure label="Extra paid in all" value={formatCurrency(result.extraPrincipal)} />
              </dl>
              <SimulationChart simulation={result} />
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>
                      <span className="sr-only">Figure</span>
                    </TableHead>
                    <TableHead className="text-right">As it is now</TableHead>
                    <TableHead className="text-right">With the extra</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="tabular-nums">
                  {[
                    {
                      label: "EMI",
                      current: formatCurrency(result.current.emi),
                      simulated: formatCurrency(result.simulated.emi),
                    },
                    {
                      label: "Number of EMIs",
                      current: result.current.emis,
                      simulated: result.simulated.emis,
                    },
                    {
                      label: "Total interest",
                      current: formatCurrency(result.current.totalInterest),
                      simulated: formatCurrency(result.simulated.totalInterest),
                    },
                  ].map((row) => (
                    <TableRow key={row.label}>
                      <TableCell className="text-muted-foreground">{row.label}</TableCell>
                      <TableCell className="text-right">{row.current}</TableCell>
                      <TableCell className="text-right font-medium">{row.simulated}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
