import { type ObdPid, pidHex } from "@automate/shared";
import { X } from "lucide-react";
import { useId } from "react";
import { Area, AreaChart, XAxis, YAxis } from "recharts";

import { Button } from "@/components/ui/button";
import { type ChartConfig, ChartContainer } from "@/components/ui/chart";
import { formatNumber } from "@/utils/format";

import { displayUnit, displayValue, formatWithUnit, readingView } from "../live-format";
import { isEngineEcu, type PidReading } from "../obd/obd-client";
import { HISTORY_MS, type Sample } from "../stores/live-store";

const config = { value: { label: "Value", color: "var(--primary)" } } satisfies ChartConfig;

const ecuLabel = (ecu: string) => (isEngineEcu(ecu) ? `${ecu} (engine)` : ecu);

/**
 * Stitch "Diagnostics — Live data" sensor detail: the last two minutes (in memory only), who
 * reported it and the formula. A side panel on desktop, a bottom sheet on mobile.
 */
export function SensorDetail({
  definition,
  ecus,
  reading,
  samples,
  now,
  onClose,
}: {
  definition: ObdPid;
  /** The ECUs that support it; empty when the car doesn't. */
  ecus: readonly string[];
  reading: PidReading | undefined;
  samples: Sample[];
  now: number;
  /** Shown as a close button (the sheet has its own). */
  onClose?: () => void;
}) {
  const fillId = `sensor-fill-${useId().replace(/[^\w-]/g, "")}`;
  const view = readingView(definition, ecus.length > 0, reading, now);
  const data = samples
    .filter(({ at }) => at > now - HISTORY_MS)
    .map(({ at, value }) => ({ at, value: displayValue(definition, value) }));
  const values = data.map(({ value }) => value);
  const unit = definition.unit === "s" ? "s" : displayUnit(definition);
  const range =
    values.length > 0
      ? `${formatNumber(Math.min(...values), { maxFractionDigits: definition.decimals })} – ${formatNumber(Math.max(...values), { maxFractionDigits: definition.decimals })} ${unit}`
      : null;
  const source =
    reading?.state === "valid"
      ? `Reported by ${ecuLabel(reading.ecu)}`
      : ecus.length > 0
        ? `Supported by ${ecus.map(ecuLabel).join(", ")}`
        : "Not supported by this car";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-heading text-base font-medium">{definition.name}</h2>
          <p className="mt-1 font-mono text-2xl tabular-nums">
            {reading?.state === "valid" ? formatWithUnit(definition, reading.value) : "—"}
          </p>
          <p className="text-xs text-muted-foreground">{view.note}</p>
        </div>
        {onClose && (
          <Button variant="ghost" size="icon" aria-label="Close sensor details" onClick={onClose}>
            <X />
          </Button>
        )}
      </div>

      <div className="flex flex-col gap-2 rounded-lg border bg-muted/30 p-3">
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>Last 2 minutes</span>
          {range && <span className="font-mono tabular-nums">{range}</span>}
        </div>
        {data.length > 1 ? (
          <ChartContainer
            config={config}
            className="aspect-auto h-28 w-full"
            role="img"
            aria-label={`${definition.name} over the last 2 minutes${range ? `, between ${range}` : ""}`}
          >
            <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
              <defs>
                <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--color-value)" stopOpacity={0.24} />
                  <stop offset="100%" stopColor="var(--color-value)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="at"
                type="number"
                domain={[now - HISTORY_MS, now]}
                ticks={[now - HISTORY_MS, now - HISTORY_MS / 2, now]}
                tickFormatter={(at: number) =>
                  at >= now ? "Now" : `−${Math.round((now - at) / 60_000)}m`
                }
                interval={0}
                padding={{ left: 14, right: 14 }}
                tickLine={false}
                axisLine={false}
                fontSize={11}
              />
              <YAxis hide domain={["dataMin", "dataMax"]} />
              <Area
                dataKey="value"
                type="monotone"
                stroke="var(--color-value)"
                strokeWidth={2}
                fill={`url(#${fillId})`}
                isAnimationActive={false}
              />
            </AreaChart>
          </ChartContainer>
        ) : (
          <p className="py-8 text-center text-xs text-muted-foreground">
            The chart fills in as readings arrive.
          </p>
        )}
      </div>

      <div className="flex flex-col gap-1.5 border-t pt-3 font-mono text-xs text-muted-foreground">
        <span>
          {source} · PID {pidHex(definition.pid)}
        </span>
        <span>Formula: {definition.formula}</span>
      </div>
    </div>
  );
}
