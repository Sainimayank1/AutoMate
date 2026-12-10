import { useQueryClient } from "@tanstack/react-query";
import { CloudOff } from "lucide-react";
import { useSyncExternalStore } from "react";

import { useConnectivityStore } from "@/stores/connectivity-store";
import { formatDateTime } from "@/utils/format";

/**
 * Without a connection, pages show what's kept on this device (offline.md §5): this line says so,
 * and how old it is. To design in Stitch with the connection indicator (phase 7).
 */
export function OfflineNotice() {
  const status = useConnectivityStore((state) => state.status);
  if (status === "online") return null;
  return (
    <p
      role="status"
      className="flex items-center gap-2 border-b bg-muted/50 px-4 py-2 text-sm text-muted-foreground"
    >
      <CloudOff aria-hidden className="size-4 shrink-0" />
      <span>
        {status === "offline" ? "Offline" : "Can't reach AutoMate"} · <ShownSince />
      </span>
    </p>
  );
}

/** The oldest data on screen: the page is at least that old. */
function ShownSince() {
  const cache = useQueryClient().getQueryCache();
  const oldest = useSyncExternalStore(
    (onChange) => cache.subscribe(onChange),
    () =>
      Math.min(
        ...cache.findAll({ type: "active" }).map((query) => query.state.dataUpdatedAt || Infinity),
      ),
  );
  return oldest === Infinity
    ? "showing what's saved on this device"
    : `updated ${formatDateTime(new Date(oldest))}`;
}
