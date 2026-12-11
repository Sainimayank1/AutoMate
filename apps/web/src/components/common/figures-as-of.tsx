import { Link } from "react-router";

import { unsynced, useSyncStore } from "@/stores/sync-store";
import { formatDateTime } from "@/utils/format";

/**
 * Figures the server worked out (dashboard, analytics) don't include changes still on this device:
 * says so, and when they were worked out (offline.md §8). Nothing when every change has synced.
 */
export function FiguresAsOf({ updatedAt }: { updatedAt: number }) {
  const count = useSyncStore(unsynced);
  if (!count || !updatedAt) return null;
  return (
    <p role="status" className="text-sm text-muted-foreground">
      As of {formatDateTime(new Date(updatedAt))}, before{" "}
      {count === 1 ? "1 change" : `${count} changes`} saved on this device.{" "}
      <Link to="/settings/sync" className="text-foreground underline underline-offset-4">
        See what's waiting
      </Link>
    </p>
  );
}
