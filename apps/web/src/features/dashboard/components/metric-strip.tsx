import {
  DashboardMetric,
  type DashboardMetrics,
  type DateWindow,
  type MetricFigure,
  PaymentState,
  type PeriodWindow,
} from "@automate/shared";
import { cn } from "cn";
import { Info } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { Card, CardContent } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { metricLabel } from "@/features/dashboard/constants";
import {
  distanceName,
  efficiencyIsConsumption,
  efficiencyLabel,
  efficiencyValue,
  formatCostPerDistance,
  formatCurrency,
  formatDate,
  formatDateRange,
  formatDistance,
  formatEfficiency,
  formatNumber,
  formatVolume,
} from "@/utils/format";

/** How a change reads: a cost going up is a warning, mileage going up is good (color-system.md). */
type Direction = "cost" | "efficiency" | "neutral";

const signed = (text: string, negative: boolean, positive: boolean) =>
  `${positive ? "+" : negative ? "−" : ""}${text}`;

/** "+12% vs 1–27 Oct", or the absolute change ("+0.6 km/L vs …") when that reads better. */
function comparison(
  figure: MetricFigure,
  previous: DateWindow,
  direction: Direction,
  absolute?: (change: string) => string,
): { text: string; tone: string; meaning: string | null } | null {
  if (figure.change === null) return null;
  const value = Number(figure.change);
  const magnitude = figure.change.replace("-", "");
  const text = absolute
    ? signed(absolute(magnitude), value < 0, value > 0)
    : figure.changePercent === null
      ? null
      : signed(`${formatNumber(Math.abs(figure.changePercent))}%`, value < 0, value > 0);
  if (text === null) return null;
  const down = value < 0;
  const tone =
    value === 0 || direction === "neutral"
      ? "text-muted-foreground"
      : direction === "cost"
        ? down
          ? "text-success"
          : "text-warning"
        : down
          ? (figure.changePercent ?? 0) <= -10
            ? "text-warning"
            : "text-muted-foreground"
          : "text-success";
  // Said in words too: the colour isn't the only signal.
  const meaning = tone === "text-success" ? "better" : tone === "text-warning" ? "worse" : null;
  return { text: `${text} vs ${formatDateRange(previous)}`, tone, meaning };
}

/**
 * Mileage as fuel per distance (L/100 km) is the reciprocal of km/L, so its change is worked out
 * from both sides in that unit, and it reads like a cost: lower is better.
 */
function consumptionFigure(figure: MetricFigure, unit: string): MetricFigure {
  const now = efficiencyValue(figure.value, unit);
  const before = efficiencyValue(figure.previous, unit);
  return {
    ...figure,
    change: now === null || before === null ? null : (Number(now) - Number(before)).toFixed(1),
  };
}

/**
 * Stitch "Dashboard" metric strip: the period's five core figures, each compared like for like,
 * each with its definition and a link to the module behind it, and the next EMI when there's a
 * loan. Every number comes from the API.
 */
export function MetricStrip({
  metrics,
  period,
  shown = Object.values(DashboardMetric),
}: {
  metrics: DashboardMetrics;
  period: PeriodWindow;
  /** The key figures the user chose (Customise), in their fixed order. */
  shown?: DashboardMetric[];
}) {
  const { spent, runningCostPerKm, mileage, distance, fuelSpend, nextEmi } = metrics;
  const previous = period.previous;
  const range = formatDateRange(period);
  // A figure without data (no loan, no EMI) isn't shown at all.
  const cards: Record<DashboardMetric, Omit<MetricCardProps, "label" | "className"> | null> = {
    spent: {
      href: "/expenses",
      info: "Everything paid for this vehicle in the period, refunds subtracted. Loan principal isn't counted: it pays the loan down.",
      value: formatCurrency(spent.value),
      compared: comparison(spent, previous, "cost"),
      otherwise: spent.records
        ? `Nothing to compare with in ${formatDateRange(previous)}`
        : `Nothing recorded in ${range}`,
    },
    runningCostPerKm: {
      href: "/expenses",
      info: `Running cost (fuel, servicing, repairs, tolls, parking, washing) ÷ ${distanceName(true)} driven, from odometer readings. Insurance, loan payments and accessories aren't in it.`,
      value: formatCostPerDistance(runningCostPerKm.value),
      compared: comparison(runningCostPerKm, previous, "cost", (change) =>
        formatCostPerDistance(change),
      ),
      otherwise:
        runningCostPerKm.value === null
          ? "Needs two odometer readings in the period"
          : `No ${distanceName(true)} to compare with in ${formatDateRange(previous)}`,
    },
    mileage: {
      href: "/fuel",
      info: "Km ÷ fuel over the full-tank to full-tank cycles that ended in the period. Partial fills roll into the next full tank.",
      value: formatEfficiency(mileage.value, mileage.unit),
      compared: efficiencyIsConsumption()
        ? comparison(
            consumptionFigure(mileage, mileage.unit),
            previous,
            "cost",
            (change) =>
              `${formatNumber(change, { maxFractionDigits: 1 })} ${efficiencyLabel(mileage.unit)}`,
          )
        : comparison(mileage, previous, "efficiency", (change) =>
            formatEfficiency(change, mileage.unit),
          ),
      otherwise: mileage.cycles
        ? `From ${formatNumber(mileage.cycles)} full-tank ${mileage.cycles === 1 ? "cycle" : "cycles"}`
        : "Needs two full-tank fill-ups",
    },
    distance: {
      href: "/fuel",
      info: "From odometer readings on fill-ups and expenses: the highest reading in the period minus the last one before it.",
      value: formatDistance(distance.value),
      compared: comparison(distance, previous, "neutral"),
      otherwise:
        distance.value === null
          ? "Needs two odometer readings in the period"
          : "From odometer readings",
    },
    fuelSpend: {
      href: "/fuel",
      info: "Fill-ups in the period, refunds subtracted, and how much fuel they bought.",
      value: formatCurrency(fuelSpend.value),
      compared: comparison(fuelSpend, previous, "cost"),
      otherwise: formatVolume(fuelSpend.quantity, fuelSpend.unit),
      extra: formatVolume(fuelSpend.quantity, fuelSpend.unit),
    },
    nextEmi: nextEmi && {
      href: `/expenses/loans/${nextEmi.loanId}`,
      info: "Your loan's next EMI, whatever the period. Only its interest counts as a cost: the principal pays the loan down.",
      value: formatCurrency(nextEmi.amount),
      compared: null,
      otherwise: (
        <span className={nextEmi.state === PaymentState.OVERDUE ? "text-destructive" : undefined}>
          {nextEmi.state === PaymentState.OVERDUE ? "Overdue since" : "Due"}{" "}
          {formatDate(nextEmi.date)} · EMI {nextEmi.number} of {nextEmi.of}
        </span>
      ),
    },
  };
  const visible = shown.filter((metric) => cards[metric]);
  return (
    <section
      aria-label="Key figures"
      className={cn("grid grid-cols-2 gap-3 md:gap-4", COLUMNS[visible.length])}
    >
      {visible.map((metric, index) => (
        <MetricCard
          key={metric}
          label={metricLabel(metric)}
          {...cards[metric]!}
          // Two across on phones: an odd one out at the end takes the whole row.
          className={
            index === visible.length - 1 && visible.length % 2 === 1
              ? "col-span-2 lg:col-span-1"
              : undefined
          }
        />
      ))}
    </section>
  );
}

/** One column per figure on desktop, six in two rows (Tailwind needs the class names in full). */
const COLUMNS = [
  "",
  "lg:grid-cols-1",
  "lg:grid-cols-2",
  "lg:grid-cols-3",
  "lg:grid-cols-4",
  "lg:grid-cols-5",
  "lg:grid-cols-3",
];

type MetricCardProps = {
  label: string;
  /** The module behind the number: the whole card opens it. */
  href: string;
  /** How it's worked out. */
  info: string;
  value: string;
  compared: { text: string; tone: string; meaning: string | null } | null;
  /** What the line under the value says when there's nothing to compare. */
  otherwise: ReactNode;
  /** Shown after the comparison. */
  extra?: string;
  className?: string;
};

function MetricCard({
  label,
  href,
  info,
  value,
  compared,
  otherwise,
  extra,
  className,
}: MetricCardProps) {
  return (
    <Card
      className={cn(
        "relative h-full transition-colors focus-within:ring-2 focus-within:ring-ring hover:bg-muted/40",
        className,
      )}
    >
      <CardContent className="flex h-full flex-col justify-between gap-2">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className="flex min-w-0 items-center gap-1">
            {/* The link covers the card (after:inset-0); the info button sits above it. */}
            <Link
              to={href}
              className="outline-none after:absolute after:inset-0 after:rounded-xl max-md:line-clamp-2 md:truncate"
            >
              {label}
            </Link>
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label={`How ${label.charAt(0).toLowerCase()}${label.slice(1)} is worked out`}
                  className="relative z-10 -m-2 shrink-0 rounded-full p-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:-m-3.5 max-md:p-3.5"
                >
                  <Info className="size-3.5" aria-hidden />
                </button>
              </PopoverTrigger>
              <PopoverContent className="w-72 text-sm">{info}</PopoverContent>
            </Popover>
          </span>
        </div>
        <div className="font-heading text-xl font-medium tabular-nums md:text-2xl">{value}</div>
        <div className="text-xs tabular-nums">
          {compared ? (
            <>
              <span className={compared.tone}>
                {compared.text}
                {extra && <span className="text-muted-foreground"> · {extra}</span>}
              </span>
              {compared.meaning && <span className="sr-only">, {compared.meaning}</span>}
            </>
          ) : (
            <span className="text-muted-foreground">{otherwise}</span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
