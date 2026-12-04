import {
  DashboardMetric,
  type DashboardMetrics,
  DEFAULT_REGIONAL,
  type PeriodWindow,
} from "@automate/shared";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";

import { useRegionalStore } from "@/stores/regional-store";

import { MetricStrip } from "./metric-strip";

const none = { value: null, previous: null, change: null, changePercent: null };
const metrics: DashboardMetrics = {
  spent: { ...none, records: 0 },
  runningCostPerKm: none,
  mileage: {
    value: "16.80",
    previous: "16.20",
    change: "0.60",
    changePercent: 4,
    unit: "km/L",
    cycles: 2,
  },
  distance: { ...none, readings: 0 },
  fuelSpend: { ...none, quantity: "0", unit: "L" },
  nextEmi: null,
} as DashboardMetrics;
const period = {
  period: "this_month",
  from: "2026-11-01",
  to: "2026-11-27",
  previous: { from: "2026-10-01", to: "2026-10-27" },
  endsToday: true,
} as PeriodWindow;

const strip = () =>
  render(
    <MemoryRouter>
      <MetricStrip metrics={metrics} period={period} shown={[DashboardMetric.MILEAGE]} />
    </MemoryRouter>,
  );

describe("MetricStrip mileage comparison", () => {
  afterEach(() => useRegionalStore.setState({ regional: DEFAULT_REGIONAL }));

  it("shows the km/L change as it is", () => {
    strip();
    expect(screen.getByText(/\+0\.6 km\/L vs/)).toBeInTheDocument();
  });

  it("works out L/100 km from both sides, where lower is better", () => {
    useRegionalStore.setState({ regional: { ...DEFAULT_REGIONAL, efficiencyUnit: "L_PER_100KM" } });
    strip();
    // 16.8 km/L is 6.0 L/100 km, 16.2 is 6.2: 0.2 less fuel per 100 km.
    expect(screen.getByText(/−0\.2 L\/100 km vs/)).toHaveClass("text-success");
  });
});
