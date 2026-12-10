import type { QueryClient, QueryKey } from "@tanstack/react-query";

import { useConnectivityStore } from "@/stores/connectivity-store";

/**
 * Offline, a record opens from a list it was seen in (offline.md §5): its row in a cached list
 * under `lists` becomes the detail query's data, dated like that list, so a failed fetch keeps it
 * on screen. Online it adds nothing; the hooks' placeholders work as before.
 */
export function seedOffline<T extends { id: string }>(
  client: QueryClient,
  lists: QueryKey,
  id: string,
) {
  const found = () => {
    if (useConnectivityStore.getState().status === "online") return undefined;
    for (const query of client.getQueryCache().findAll({ queryKey: lists })) {
      const data = query.state.data as T[] | { items?: T[] } | undefined;
      const item = (Array.isArray(data) ? data : data?.items)?.find((row) => row.id === id);
      if (item) return { item, updatedAt: query.state.dataUpdatedAt };
    }
    return undefined;
  };
  return {
    initialData: () => found()?.item,
    initialDataUpdatedAt: () => found()?.updatedAt,
  };
}
