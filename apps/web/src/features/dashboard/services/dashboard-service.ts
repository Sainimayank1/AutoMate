import type {
  ActivityItem,
  DashboardActivityQuery,
  DashboardLayout,
  DashboardOverview,
  DashboardOverviewQuery,
  DismissDashboardItemValues,
} from "@automate/shared";

import { request, requestPage } from "@/lib/api-client";
import { requestOrQueue, saveAction } from "@/lib/offline/save";

/** Dashboard endpoints; every figure is computed by the API (docs/architecture/dashboard.md). */
export const dashboardService = {
  overview: (params: Partial<DashboardOverviewQuery>) =>
    request<DashboardOverview>({ url: "/dashboard/overview", params }),
  /** What happened to the vehicle, newest first, a page at a time. */
  activity: (params: DashboardActivityQuery) =>
    requestPage<ActivityItem>({ url: "/dashboard/activity", params }),
  /** The signed-in user's layout (the default until they save one). */
  layout: () => request<DashboardLayout>({ url: "/dashboard/layout" }),
  /** Hide an information-only action-centre item for a vehicle. */
  /** Waits on the device too; dismissing twice changes nothing more. */
  dismiss: (values: DismissDashboardItemValues) =>
    saveAction<void>(
      {
        entity: "dashboard",
        id: `${values.vehicleId}:${values.itemId}`,
        url: "/dashboard/dismissals",
        label: "Dashboard item",
        verb: "Dismissed",
      },
      { ...values },
    ),
  /** The whole layout each time: queued offline, the latest replaces the rest. */
  saveLayout: (layout: DashboardLayout) =>
    requestOrQueue<DashboardLayout>({
      entity: "dashboard",
      entityId: "layout",
      kind: "update",
      method: "PUT",
      url: "/dashboard/layout",
      label: "Dashboard layout",
      body: { ...layout },
    }),
};
