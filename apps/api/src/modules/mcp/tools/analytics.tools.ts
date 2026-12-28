import {
  analyticsQuerySchema,
  dashboardActivityQuerySchema,
  dashboardOverviewQuerySchema,
  reminderListQuerySchema,
} from "@automate/shared";

import { AnalyticsController } from "@/modules/analytics/analytics.controller";
import { DashboardController } from "@/modules/dashboard/dashboard.controller";
import { RemindersController } from "@/modules/notifications/reminders.controller";

import { defineTool } from "../server/mcp-tool";

/** These bring several areas together, so they have a scope of their own. */
const scope = "automate.analytics.read";

export const analyticsTools = [
  defineTool({
    name: "get_vehicle_dashboard",
    title: "Vehicle overview",
    description:
      "One vehicle at a glance over a period and compared with the one before: spending, mileage, distance, upcoming services, documents and what needs attention.",
    scope,
    kind: "read",
    input: dashboardOverviewQuerySchema,
    run: (query, call) =>
      call(DashboardController, "overview", { query }, (dashboard, owner) =>
        dashboard.overview(owner, query),
      ),
  }),
  defineTool({
    name: "get_recent_records",
    title: "Recent records",
    description:
      "A vehicle's latest fill-ups, expenses, services, trips and documents in one list.",
    scope,
    kind: "read",
    input: dashboardActivityQuerySchema,
    run: (query, call) =>
      call(DashboardController, "activity", { query }, (dashboard, owner) =>
        dashboard.activity(owner, query),
      ),
  }),
  defineTool({
    name: "compare_vehicles",
    title: "Compare vehicles",
    description:
      "The person's own vehicles side by side over a period: cost, distance, mileage and cost per km.",
    scope,
    kind: "read",
    input: analyticsQuerySchema,
    run: (query, call) =>
      call(AnalyticsController, "overview", { query }, (analytics, _owner, user) =>
        analytics.overview(user, query),
      ),
  }),
  defineTool({
    name: "get_vehicle_reminders",
    title: "Reminders",
    description: "The person's own reminders, open or done, for one vehicle or all.",
    scope,
    kind: "read",
    input: reminderListQuerySchema,
    run: (query, call) =>
      call(RemindersController, "list", { query }, (reminders, _owner, user) =>
        reminders.list(user, query),
      ),
  }),
];
