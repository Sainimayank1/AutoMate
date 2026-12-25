import { canOnVehicle, type Vehicle } from "@automate/shared";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { diagnosticsKeys } from "@/features/diagnostics/hooks/use-diagnostic-scans";
import { diagnosticsService } from "@/features/diagnostics/services/diagnostics-service";
import { documentsCopyQuery, documentSummaryQuery } from "@/features/documents/hooks/use-documents";
import { budgetKeys } from "@/features/expenses/hooks/use-budgets";
import {
  expenseCategoriesQuery,
  expenseKeys,
  expensesCopyQuery,
  expenseSummaryQuery,
  expenseTrendQuery,
} from "@/features/expenses/hooks/use-expenses";
import { recurringKeys } from "@/features/expenses/hooks/use-recurring";
import { budgetService } from "@/features/expenses/services/budget-service";
import { expenseService } from "@/features/expenses/services/expense-service";
import { recurringService } from "@/features/expenses/services/recurring-service";
import {
  fuelCopyQuery,
  fuelEntriesQuery,
  fuelKeys,
  fuelSummaryQuery,
} from "@/features/fuel/hooks/use-fuel";
import { fuelService } from "@/features/fuel/services/fuel-service";
import { vehiclesQuery } from "@/features/garage/hooks/use-vehicles";
import { maintenanceKeys } from "@/features/maintenance/hooks/maintenance-keys";
import {
  maintenanceOverviewQuery,
  OVERVIEW_PERIOD,
  recordsCopyQuery,
} from "@/features/maintenance/hooks/use-maintenance";
import {
  type ComponentListParams,
  type InspectionListParams,
  maintenanceService,
} from "@/features/maintenance/services/maintenance-service";
import {
  notificationKeys,
  notificationSummaryQuery,
} from "@/features/notifications/hooks/use-notifications";
import { notificationsService } from "@/features/notifications/services/notifications-service";
import { preferencesQuery } from "@/features/settings/hooks/use-settings";
import { tripsKeys } from "@/features/trips/hooks/trips-keys";
import {
  TRIP_OVERVIEW_PERIOD,
  tripCategoriesQuery,
  tripOverviewQuery,
  tripsCopyQuery,
} from "@/features/trips/hooks/use-trips";
import { tripsService } from "@/features/trips/services/trips-service";
import { request } from "@/lib/api-client";
import { lastWarmUp, markWarmUp, refreshKept } from "@/lib/offline/query-cache";
import { useConnectivityStore } from "@/stores/connectivity-store";
import { useSessionStore } from "@/stores/session-store";

const DAY = 24 * 60 * 60 * 1000;
/** Between the other pages' requests: at most 60 a minute, half of what the API allows a client. */
const PAGE_GAP_MS = 1000;

/**
 * "Prepare for offline" (offline.md §5): after signing in, and at most daily while online, fetch
 * what the core screens and forms need, so they open without a connection even if not visited yet.
 * Only for "Keep me signed in" sessions (their data is kept). Renders nothing.
 */
export function PrepareOffline() {
  const client = useQueryClient();
  const userId = useSessionStore((state) =>
    state.status === "authenticated" && state.session?.persistent ? state.session.user.id : null,
  );
  const online = useConnectivityStore((state) => state.status === "online");
  useEffect(() => {
    if (userId && online) void prepare(client, userId);
  }, [client, userId, online]);
  return null;
}

let running: Promise<void> | null = null;

/** One at a time per page; a failed request just leaves that view for the next run. */
function prepare(client: QueryClient, userId: string) {
  running ??= (async () => {
    if (Date.now() - (await lastWarmUp()) < DAY) return;
    const vehicles = await refreshKept(client, vehiclesQuery(false));
    await Promise.allSettled([
      refreshKept(client, vehiclesQuery(true)),
      refreshKept(client, expenseCategoriesQuery()),
      refreshKept(client, tripCategoriesQuery()),
      refreshKept(client, notificationSummaryQuery()),
      refreshKept(client, preferencesQuery()),
      // Full copies of the lists that filter offline (offline.md §5).
      refreshKept(client, expensesCopyQuery()),
      refreshKept(client, tripsCopyQuery()),
      refreshKept(client, documentsCopyQuery()),
      refreshKept(client, documentSummaryQuery(undefined)),
      ...vehicles.flatMap(({ id }) => [
        refreshKept(client, fuelEntriesQuery(id)),
        refreshKept(client, fuelSummaryQuery(id)),
        // The schedules page's overview, and the overview page's first period.
        refreshKept(client, maintenanceOverviewQuery(id)),
        refreshKept(client, maintenanceOverviewQuery(id, { period: OVERVIEW_PERIOD })),
        refreshKept(client, expenseTrendQuery(id)),
        refreshKept(client, tripOverviewQuery({ period: TRIP_OVERVIEW_PERIOD, vehicleId: id })),
        refreshKept(client, expenseSummaryQuery(id)),
        refreshKept(client, fuelCopyQuery(id)),
        refreshKept(client, recordsCopyQuery(id)),
      ]),
    ]);
    await markWarmUp();
    void prepareOtherPages(client, userId, otherPages(vehicles));
  })()
    .catch(() => undefined)
    .finally(() => {
      running = null;
    });
  return running;
}

/**
 * Every other page's first view, one request at a time, so each opens offline too. Stops when the
 * account changes or the API stops answering; what's left waits for the next day's warm-up.
 */
async function prepareOtherPages(client: QueryClient, userId: string, pages: Kept[]) {
  for (const options of pages) {
    await new Promise((resolve) => setTimeout(resolve, PAGE_GAP_MS));
    const { status, session } = useSessionStore.getState();
    if (status !== "authenticated" || session?.user.id !== userId) return;
    if (useConnectivityStore.getState().status !== "online") return;
    await refreshKept(client, options).catch(() => undefined);
  }
}

type Kept = { queryKey: readonly unknown[]; queryFn: () => Promise<unknown> };

/**
 * The first view of each page the lists above don't cover, as the page asks for it (same key,
 * same service call as its hook), for the account and then each vehicle.
 */
function otherPages(vehicles: Vehicle[]): Kept[] {
  const month = { period: "this_month" } as const;
  const upcoming = { page: 1, pageSize: 8, view: "upcoming" } as const;
  const finance = (vehicleId?: string): Kept[] => [
    {
      queryKey: recurringKeys.list({ page: 1, pageSize: 10, vehicleId }),
      queryFn: () => recurringService.list({ page: 1, pageSize: 10, vehicleId }),
    },
    {
      queryKey: recurringKeys.payments({ ...upcoming, vehicleId }),
      queryFn: () => recurringService.payments({ ...upcoming, vehicleId }),
    },
    {
      queryKey: recurringKeys.loans({ page: 1, pageSize: 4, vehicleId }),
      queryFn: () => recurringService.loans({ page: 1, pageSize: 4, vehicleId }),
    },
  ];
  const perVehicle = (vehicleId?: string): Kept[] => [
    {
      queryKey: tripsKeys.allCosts({ page: 1, ...month, vehicleId }),
      queryFn: () => tripsService.allCosts({ page: 1, ...month, vehicleId }),
    },
    {
      queryKey: tripsKeys.costsSummary({ ...month, vehicleId }),
      queryFn: () => tripsService.costsSummary({ ...month, vehicleId }),
    },
    {
      queryKey: tripsKeys.analytics({ ...month, vehicleId }),
      queryFn: () => tripsService.analytics({ ...month, vehicleId }),
    },
    {
      queryKey: tripsKeys.planList({ page: 1, view: "upcoming", vehicleId }),
      queryFn: () => tripsService.plans({ page: 1, view: "upcoming", vehicleId }),
    },
  ];
  const workshops = [
    { page: 1 },
    { pageSize: 1 },
    { pageSize: 1, preferred: true },
    { archived: true, pageSize: 1 },
  ];
  const account: Kept[] = [
    // The fleet page (use-analytics.ts), under `expenses` like there.
    {
      queryKey: ["expenses", "analytics", { period: "this_year" }],
      queryFn: () => request({ url: "/analytics/overview", params: { period: "this_year" } }),
    },
    {
      queryKey: notificationKeys.list({ filter: "all", page: 1, pageSize: 20 }),
      queryFn: () => notificationsService.list({ filter: "all", page: 1, pageSize: 20 }),
    },
    {
      queryKey: notificationKeys.reminders({ page: 1, pageSize: 20, status: "open" }),
      queryFn: () => notificationsService.reminders({ page: 1, pageSize: 20, status: "open" }),
    },
    { queryKey: maintenanceKeys.providers, queryFn: () => maintenanceService.providers() },
    ...workshops.map((params) => ({
      queryKey: maintenanceKeys.workshops(params),
      queryFn: () => maintenanceService.workshops(params),
    })),
    ...finance(undefined),
    ...perVehicle(undefined),
  ];
  return [
    ...account,
    ...vehicles.flatMap(({ id, access }): Kept[] => [
      ...perVehicle(id),
      // Money figures only where your role may read them.
      ...(canOnVehicle(access?.role ?? "OWNER", "finance.read")
        ? [
            ...finance(id),
            { queryKey: budgetKeys.all(id), queryFn: () => budgetService.all({ vehicleId: id }) },
            {
              queryKey: expenseKeys.ownership({ period: "this_year", vehicleId: id }),
              queryFn: () => expenseService.ownership({ period: "this_year", vehicleId: id }),
            },
          ]
        : []),
      {
        queryKey: expenseKeys.insights(id),
        queryFn: () => expenseService.insights({ vehicleId: id }),
      },
      {
        queryKey: fuelKeys.stationsSummary({ vehicleId: id }),
        queryFn: () => fuelService.stationsSummary({ vehicleId: id }),
      },
      ...[{ page: 1 }, { once: true, page: 1, pageSize: 20 }, { pageSize: 100 }].map((params) => ({
        queryKey: maintenanceKeys.list(id, params),
        queryFn: () => maintenanceService.list(id, params),
      })),
      ...[
        { page: 1, state: "installed" },
        { pageSize: 1, state: "history" },
        { pageSize: 100 },
      ].map((params) => ({
        queryKey: maintenanceKeys.components(id, params as ComponentListParams),
        queryFn: () => maintenanceService.components(id, params as ComponentListParams),
      })),
      ...[
        { page: 1 },
        { kind: "SELF_CHECK", pageSize: 1 },
        { kind: "PROFESSIONAL", pageSize: 1 },
      ].map((params) => ({
        queryKey: maintenanceKeys.inspections(id, params as InspectionListParams),
        queryFn: () => maintenanceService.inspections(id, params as InspectionListParams),
      })),
      {
        queryKey: maintenanceKeys.analytics(id, "last_12_months"),
        queryFn: () => maintenanceService.analytics(id, "last_12_months"),
      },
      { queryKey: maintenanceKeys.plan(id), queryFn: () => maintenanceService.plan(id) },
      ...[{ pageSize: 1 }, { page: 1 }].map((params) => ({
        queryKey: diagnosticsKeys.scans(id, params),
        queryFn: () => diagnosticsService.scans(id, params),
      })),
      {
        queryKey: diagnosticsKeys.codes(id, { pageSize: 100 }),
        queryFn: () => diagnosticsService.codes(id, { pageSize: 100 }),
      },
    ]),
  ];
}
