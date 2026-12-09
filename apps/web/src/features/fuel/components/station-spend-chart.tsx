import type { StationMonth } from "@automate/shared";
import { format, parseISO } from "date-fns";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import { formatCurrency, formatCurrencyCompact } from "@/utils/format";

const config = { spend: { label: "Spent", color: "var(--chart-1)" } } satisfies ChartConfig;

const monthLabel = (month: string) => format(parseISO(`${month}-01`), "MMM yy");

/** A station's spend by month, from the API's figures (the Maintenance spending chart's style). */
export function StationSpendChart({ months }: { months: StationMonth[] }) {
  // Numbers for plotting only; the tooltip formats the API's strings.
  const data = months.map((month) => ({ ...month, spend: Number(month.totalAmount) }));
  return (
    <ChartContainer
      config={config}
      className="aspect-auto h-48 w-full"
      role="img"
      aria-label={`Spending at this station by month, ${monthLabel(months[0]!.month)} to ${monthLabel(months.at(-1)!.month)}`}
    >
      <BarChart data={data} margin={{ top: 8, right: 4, left: 4 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis
          dataKey="month"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={12}
          tickFormatter={monthLabel}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={48}
          tickFormatter={(value: number) => formatCurrencyCompact(value)}
        />
        <ChartTooltip
          cursor={false}
          content={
            <ChartTooltipContent
              labelFormatter={(_, payload) => {
                const month = (payload[0]?.payload as StationMonth | undefined)?.month;
                return month ? format(parseISO(`${month}-01`), "MMMM yyyy") : "";
              }}
              formatter={(_value, _name, item) => {
                const month = item.payload as StationMonth;
                return (
                  <span className="flex w-full justify-between gap-4">
                    <span className="text-muted-foreground">
                      {month.visits} {month.visits === 1 ? "visit" : "visits"}
                    </span>
                    <span className="font-mono tabular-nums">
                      {formatCurrency(month.totalAmount)}
                    </span>
                  </span>
                );
              }}
            />
          }
        />
        <Bar dataKey="spend" fill="var(--color-spend)" radius={[4, 4, 0, 0]} maxBarSize={32} />
      </BarChart>
    </ChartContainer>
  );
}
