import { cn } from "cn";
import type { ReactNode } from "react";

const RADIUS = 46;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
/** 270°, open at the bottom like a speedometer. */
const ARC = CIRCUMFERENCE * 0.75;

/**
 * A thin gauge arc (component-guidelines.md "GaugeRing"): `muted` track, `primary` fill, the
 * value centred as `children`. A null value draws the track only. Size it with `className`.
 */
export function GaugeRing({
  value,
  min = 0,
  max,
  label,
  className,
  children,
}: {
  value: number | null;
  min?: number;
  max: number;
  /** Read by screen readers, e.g. "Engine speed 812 rpm". */
  label: string;
  className?: string;
  children?: ReactNode;
}) {
  const fraction = value === null ? 0 : Math.min(1, Math.max(0, (value - min) / (max - min)));
  const arc = (length: number) => ({
    cx: 60,
    cy: 60,
    r: RADIUS,
    fill: "none",
    strokeWidth: 3.5,
    strokeLinecap: "round" as const,
    strokeDasharray: `${length} ${CIRCUMFERENCE}`,
    transform: "rotate(135 60 60)",
  });
  return (
    <div role="img" aria-label={label} className={cn("relative aspect-square", className)}>
      <svg viewBox="0 0 120 120" className="size-full" aria-hidden>
        <circle {...arc(ARC)} className="stroke-muted" />
        {fraction > 0 && (
          <circle
            {...arc(fraction * ARC)}
            className="stroke-primary ease-out motion-safe:transition-[stroke-dasharray] motion-safe:duration-400"
          />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>
    </div>
  );
}
