import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { documentsCopyQuery, documentSummaryQuery } from "@/features/documents/hooks/use-documents";
import {
  expenseCategoriesQuery,
  expensesCopyQuery,
  expenseSummaryQuery,
  expenseTrendQuery,
} from "@/features/expenses/hooks/use-expenses";
import { fuelCopyQuery, fuelEntriesQuery, fuelSummaryQuery } from "@/features/fuel/hooks/use-fuel";
import { vehiclesQuery } from "@/features/garage/hooks/use-vehicles";
import {
  maintenanceOverviewQuery,
  OVERVIEW_PERIOD,
  recordsCopyQuery,
} from "@/features/maintenance/hooks/use-maintenance";
import { notificationSummaryQuery } from "@/features/notifications/hooks/use-notifications";
import { preferencesQuery } from "@/features/settings/hooks/use-settings";
import {
  TRIP_OVERVIEW_PERIOD,
  tripCategoriesQuery,
  tripOverviewQuery,
  tripsCopyQuery,
} from "@/features/trips/hooks/use-trips";
import { lastWarmUp, markWarmUp, refreshKept } from "@/lib/offline/query-cache";
import { useConnectivityStore } from "@/stores/connectivity-store";
import { useSessionStore } from "@/stores/session-store";

const DAY = 24 * 60 * 60 * 1000;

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
    if (userId && online) void prepare(client);
  }, [client, userId, online]);
  return null;
}

let running: Promise<void> | null = null;

/** One at a time per page; a failed request just leaves that view for the next run. */
function prepare(client: QueryClient) {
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
  })()
    .catch(() => undefined)
    .finally(() => {
      running = null;
    });
  return running;
}
