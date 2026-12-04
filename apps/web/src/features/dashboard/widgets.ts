import { DashboardWidget } from "@automate/shared";
import {
  CalendarClock,
  Fuel,
  Gauge,
  History,
  Lightbulb,
  type LucideIcon,
  Route,
  Wrench,
} from "lucide-react";

import { ReceiptCurrencyIcon } from "@/components/common/currency-icon";

/** How a section sits in the dashboard grid: small cards share a row (up to three). */
export type WidgetSize = "full" | "small";

export interface WidgetDefinition {
  id: DashboardWidget;
  label: string;
  /** One line for the edit mode and the hidden-sections tray. */
  description: string;
  icon: LucideIcon;
  size: WidgetSize;
}

/**
 * The sections the user can arrange (docs/architecture/dashboard.md §3), in one place: their
 * label, icon and size. The order and visibility live in the user's saved layout; the default
 * order is `DashboardWidget`'s. What each section renders stays with the dashboard route.
 */
export const WIDGETS: Record<DashboardWidget, WidgetDefinition> = {
  [DashboardWidget.METRICS]: {
    id: DashboardWidget.METRICS,
    label: "Key figures",
    description: "Spent, running cost, mileage, distance and fuel",
    icon: Gauge,
    size: "full",
  },
  [DashboardWidget.INSIGHTS]: {
    id: DashboardWidget.INSIGHTS,
    label: "Smart insights",
    description: "What changed against the period before",
    icon: Lightbulb,
    size: "full",
  },
  [DashboardWidget.SPENDING]: {
    id: DashboardWidget.SPENDING,
    label: "Spending",
    description: "Monthly spending and where it went",
    icon: ReceiptCurrencyIcon,
    size: "full",
  },
  [DashboardWidget.FUEL]: {
    id: DashboardWidget.FUEL,
    label: "Fuel & mileage",
    description: "Mileage over full-tank fill-ups and fuel this period",
    icon: Fuel,
    size: "full",
  },
  [DashboardWidget.MAINTENANCE]: {
    id: DashboardWidget.MAINTENANCE,
    label: "Maintenance",
    description: "Overdue and upcoming service",
    icon: Wrench,
    size: "small",
  },
  [DashboardWidget.EXPIRIES]: {
    id: DashboardWidget.EXPIRIES,
    label: "Expiry dates",
    description: "Insurance, PUC and other documents",
    icon: CalendarClock,
    size: "small",
  },
  [DashboardWidget.DRIVING]: {
    id: DashboardWidget.DRIVING,
    label: "Driving",
    description: "Distance and trips this period",
    icon: Route,
    size: "small",
  },
  [DashboardWidget.ACTIVITY]: {
    id: DashboardWidget.ACTIVITY,
    label: "Recent activity",
    description: "Fill-ups, expenses and service, newest first",
    icon: History,
    size: "full",
  },
};

/** Element ids of a section's edit controls, so focus can follow a move, hide or show. */
export const editMenuId = (id: string) => `dashboard-edit-${id}-menu`;
export const showButtonId = (id: string) => `dashboard-show-${id}`;
export const dragHandleId = (id: string) => `dashboard-edit-${id}-handle`;

/** A section alone in its row. */
export const FULL_ROW = "lg:col-span-6";

const SPAN = { 1: FULL_ROW, 2: "lg:col-span-3", 3: "lg:col-span-2" } as const;

/**
 * The grid column class of each shown section in a 6-column grid: a full section takes the row;
 * consecutive small cards share it, two or three across (a lone small card takes the row).
 */
export function gridSpans(shown: DashboardWidget[]): Map<DashboardWidget, string> {
  const spans = new Map<DashboardWidget, string>();
  let run: DashboardWidget[] = [];
  const flush = () => {
    for (let start = 0; start < run.length; start += 3) {
      const row = run.slice(start, start + 3);
      for (const id of row) spans.set(id, SPAN[row.length as 1 | 2 | 3]);
    }
    run = [];
  };
  for (const id of shown) {
    if (WIDGETS[id].size === "small") {
      run.push(id);
    } else {
      flush();
      spans.set(id, SPAN[1]);
    }
  }
  flush();
  return spans;
}
