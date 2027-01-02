import type { LoanProgress, LoanSimulation } from "@automate/shared";
import { format, parseISO } from "date-fns";
import type { ReactElement, ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  type ChartConfig,
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import { formatCurrency, formatCurrencyCompact } from "@/utils/format";

// Numbers below are for plotting only; every label formats the API's figures.
const monthYear = (date: string) => format(parseISO(date), "MMM yyyy");
/** A skipped EMI has negative principal (its interest was added): nothing to draw. */
const plot = (value: string) => Math.max(Number(value), 0);

function ChartCard({
  title,
  note,
  children,
}: {
  title: string;
  note: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-col gap-1">
        <CardTitle role="heading" aria-level={2}>
          {title}
        </CardTitle>
        <p className="text-sm text-muted-foreground tabular-nums">{note}</p>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

const tooltip = (config: ChartConfig, label?: (key: string) => string) => (
  <ChartTooltip
    cursor={false}
    content={
      <ChartTooltipContent
        labelFormatter={(_, payload) => {
          const key = (payload[0]?.payload as { key?: string } | undefined)?.key;
          return key ? (label ?? monthYear)(key) : null;
        }}
        formatter={(value, name) => (
          <div className="flex w-full justify-between gap-4">
            <span className="text-muted-foreground">{config[String(name)]?.label}</span>
            <span className="font-mono tabular-nums">{formatCurrency(value as number)}</span>
          </div>
        )}
      />
    }
  />
);

const legend = (
  <ChartLegend
    verticalAlign="top"
    itemSorter={null}
    content={
      <ChartLegendContent className="flex-wrap gap-x-4 gap-y-1 pt-0 pb-3 [&>div]:whitespace-nowrap" />
    }
  />
);

const moneyAxis = (
  <YAxis
    tickLine={false}
    axisLine={false}
    width={56}
    tickFormatter={(value: number) => formatCurrencyCompact(value)}
  />
);

const monthAxis = (
  <XAxis
    dataKey="key"
    tickLine={false}
    axisLine={false}
    tickMargin={8}
    minTickGap={32}
    tickFormatter={(key: string) => format(parseISO(key), "MMM yy")}
  />
);

function Frame({
  config,
  label,
  className = "h-56",
  children,
}: {
  config: ChartConfig;
  label: string;
  className?: string;
  children: ReactElement;
}) {
  return (
    <ChartContainer
      config={config}
      className={`aspect-auto w-full ${className}`}
      role="img"
      aria-label={label}
    >
      {children}
    </ChartContainer>
  );
}

const today = (key: string | undefined) =>
  key && (
    <ReferenceLine
      x={key}
      stroke="var(--border)"
      label={{ value: "Today", position: "insideTopRight", fill: "var(--muted-foreground)" }}
    />
  );

const BALANCE = {
  original: { label: "Original plan", color: "var(--muted-foreground)" },
  revised: { label: "Your loan", color: "var(--chart-1)" },
} satisfies ChartConfig;

/** What's owed month by month, as agreed and as it's being repaid. */
export function BalanceChart({ progress }: { progress: LoanProgress }) {
  const points = progress.timeline.map((point) => ({
    key: point.date,
    original: Number(point.originalBalance),
    revised: Number(point.revisedBalance),
  }));
  const last = progress.timeline.filter((point) => point.past).at(-1)?.date;
  const { original, revised } = progress;
  return (
    <ChartCard
      title="Outstanding balance"
      note={`Your loan ends ${monthYear(revised.endDate)}; the original plan, ${monthYear(original.endDate)}`}
    >
      <Frame
        config={BALANCE}
        className="h-64"
        label={`Outstanding balance by month. The original plan reaches zero in ${monthYear(original.endDate)}, your loan in ${monthYear(revised.endDate)}.`}
      >
        <LineChart data={points} margin={{ top: 8, right: 8, left: 4 }}>
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          {monthAxis}
          {moneyAxis}
          {tooltip(BALANCE)}
          {legend}
          {today(last)}
          <Line
            dataKey="original"
            stroke="var(--color-original)"
            strokeDasharray="4 4"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
          <Line
            dataKey="revised"
            stroke="var(--color-revised)"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </Frame>
    </ChartCard>
  );
}

const INTEREST = {
  original: { label: "Original plan", color: "var(--muted-foreground)" },
  paid: { label: "Paid", color: "var(--chart-4)" },
  projected: { label: "Still to pay (projected)", color: "var(--chart-5)" },
  saved: { label: "Saved", color: "var(--chart-3)" },
} satisfies ChartConfig;

/** Total interest as agreed, against paid + still to come, with what the extras take off. */
export function InterestChart({ progress }: { progress: LoanProgress }) {
  const { original, revised, interest, savings } = progress;
  const points = [
    { key: "Original", original: plot(original.totalInterest) },
    {
      key: "Yours",
      paid: plot(interest.paid),
      projected: plot(interest.projected),
      saved: plot(savings.interest),
    },
  ];
  return (
    <ChartCard
      title="Total interest"
      note={`${formatCurrency(revised.totalInterest)} now, ${formatCurrency(original.totalInterest)} in the original plan`}
    >
      <Frame
        config={INTEREST}
        className="h-64"
        label={`Total interest: ${formatCurrency(original.totalInterest)} in the original plan, ${formatCurrency(revised.totalInterest)} now, of which ${formatCurrency(interest.paid)} is paid.`}
      >
        <BarChart data={points} layout="vertical" margin={{ top: 8, right: 8, left: 4 }}>
          <CartesianGrid horizontal={false} strokeDasharray="3 3" />
          <XAxis
            type="number"
            tickLine={false}
            axisLine={false}
            tickFormatter={(value: number) => formatCurrencyCompact(value)}
          />
          <YAxis type="category" dataKey="key" tickLine={false} axisLine={false} width={56} />
          {tooltip(INTEREST, (key) => (key === "Yours" ? "Your loan" : "Original plan"))}
          {legend}
          {(["original", "paid", "projected", "saved"] as const).map((key) => (
            <Bar
              key={key}
              dataKey={key}
              stackId="interest"
              fill={`var(--color-${key})`}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </Frame>
    </ChartCard>
  );
}

const SPLIT = {
  principal: { label: "Principal in the EMI", color: "var(--chart-1)" },
  extra: { label: "Extra principal", color: "var(--chart-3)" },
  interest: { label: "Interest", color: "var(--chart-4)" },
} satisfies ChartConfig;

/** Where each month's money goes: principal, extra principal and interest. */
export function SplitChart({ progress }: { progress: LoanProgress }) {
  const months = progress.timeline.slice(0, progress.revised.emis);
  const last = months.filter((point) => point.past).at(-1)?.date;
  return (
    <ChartCard
      title="Principal and interest"
      note="Each month of your loan; after today, projected"
    >
      <Frame
        config={SPLIT}
        className="h-64"
        label={`Principal and interest by month, over ${progress.revised.emis} EMIs. Interest falls as the balance does.`}
      >
        <BarChart
          data={months.map((point) => ({
            key: point.date,
            principal: plot(point.principal),
            extra: plot(point.extra),
            interest: plot(point.interest),
          }))}
          margin={{ top: 8, right: 8, left: 4 }}
        >
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          {monthAxis}
          {moneyAxis}
          {tooltip(SPLIT)}
          {legend}
          {today(last)}
          {(["principal", "extra", "interest"] as const).map((key) => (
            <Bar
              key={key}
              dataKey={key}
              stackId="split"
              fill={`var(--color-${key})`}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </Frame>
    </ChartCard>
  );
}

const PAID = {
  emi: { label: "EMI paid", color: "var(--chart-1)" },
  extra: { label: "Extra principal", color: "var(--chart-3)" },
  scheduled: { label: "Scheduled EMI", color: "var(--muted-foreground)" },
} satisfies ChartConfig;

/** What was really paid each month, against the EMI that was due. */
export function PaidChart({ progress }: { progress: LoanProgress }) {
  if (!progress.paidByMonth.length) return null;
  return (
    <ChartCard title="Paid by month" note="Recorded payments only, by the month you paid them">
      <Frame
        config={PAID}
        label={`Paid by month: ${progress.paidByMonth
          .map(
            (row) =>
              `${monthYear(`${row.month}-01`)} EMI ${formatCurrency(row.emi)}, extra ${formatCurrency(row.extra)}`,
          )
          .join("; ")}`}
      >
        <ComposedChart
          data={progress.paidByMonth.map((row) => ({
            key: `${row.month}-01`,
            emi: plot(row.emi),
            extra: plot(row.extra),
            scheduled: Number(row.scheduledEmi),
          }))}
          margin={{ top: 8, right: 8, left: 4 }}
        >
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          {monthAxis}
          {moneyAxis}
          {tooltip(PAID)}
          {legend}
          {(["emi", "extra"] as const).map((key) => (
            <Bar
              key={key}
              dataKey={key}
              stackId="paid"
              fill={`var(--color-${key})`}
              maxBarSize={48}
              isAnimationActive={false}
            />
          ))}
          <Line
            dataKey="scheduled"
            type="step"
            stroke="var(--color-scheduled)"
            strokeDasharray="4 4"
            dot={{ r: 2 }}
            isAnimationActive={false}
          />
        </ComposedChart>
      </Frame>
    </ChartCard>
  );
}

const WHAT_IF = {
  current: { label: "As it is now", color: "var(--muted-foreground)" },
  simulated: { label: "With the extra", color: "var(--chart-1)" },
} satisfies ChartConfig;

export function SimulationChart({ simulation }: { simulation: LoanSimulation }) {
  return (
    <Frame
      config={WHAT_IF}
      label={`Outstanding balance by month: it reaches zero in ${monthYear(simulation.current.endDate)} as it is now, in ${monthYear(simulation.simulated.endDate)} with the extra.`}
    >
      <LineChart
        data={simulation.timeline.map((point) => ({
          key: point.date,
          current: Number(point.currentBalance),
          simulated: Number(point.simulatedBalance),
        }))}
        margin={{ top: 8, right: 8, left: 4 }}
      >
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        {monthAxis}
        {moneyAxis}
        {tooltip(WHAT_IF)}
        {legend}
        <Line
          dataKey="current"
          stroke="var(--color-current)"
          strokeDasharray="4 4"
          strokeWidth={2}
          dot={false}
          isAnimationActive={false}
        />
        <Line
          dataKey="simulated"
          stroke="var(--color-simulated)"
          strokeWidth={2}
          dot={false}
          isAnimationActive={false}
        />
      </LineChart>
    </Frame>
  );
}
