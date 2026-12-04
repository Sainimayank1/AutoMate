import { DashboardMetric, ReportingPeriod } from "@automate/shared";

import { distanceLabel } from "@/utils/format";

export const PERIOD_LABELS: Record<ReportingPeriod, string> = {
  [ReportingPeriod.THIS_MONTH]: "This month",
  [ReportingPeriod.LAST_MONTH]: "Last month",
  [ReportingPeriod.LAST_3_MONTHS]: "Last 3 months",
  [ReportingPeriod.THIS_YEAR]: "This year",
  [ReportingPeriod.LAST_12_MONTHS]: "Last 12 months",
  [ReportingPeriod.CUSTOM]: "Custom range",
  [ReportingPeriod.THIS_WEEK]: "This week",
  [ReportingPeriod.LAST_6_MONTHS]: "Last 6 months",
  [ReportingPeriod.ALL_TIME]: "All time",
};

const METRIC_LABELS: Record<DashboardMetric, string> = {
  [DashboardMetric.SPENT]: "Spent",
  [DashboardMetric.RUNNING_COST_PER_KM]: "Running cost / km",
  [DashboardMetric.MILEAGE]: "Average mileage",
  [DashboardMetric.DISTANCE]: "Distance",
  [DashboardMetric.FUEL_SPEND]: "Fuel spend",
  [DashboardMetric.NEXT_EMI]: "Next EMI",
};

/** "Running cost / km" (or "/ mi"): the key figure's name in the account's distance unit. */
export const metricLabel = (metric: DashboardMetric) =>
  metric === DashboardMetric.RUNNING_COST_PER_KM
    ? `Running cost / ${distanceLabel()}`
    : METRIC_LABELS[metric];
