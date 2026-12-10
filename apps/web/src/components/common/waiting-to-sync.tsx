import { useQuery } from "@tanstack/react-query";
import { CircleAlert, CloudUpload, GitCompareArrows, type LucideIcon } from "lucide-react";
import { useId, useState } from "react";

import { ReviewChange } from "@/components/common/review-change";
import { StatusBadge, type StatusTone } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { Operation, OperationKind, Synced } from "@/lib/offline/outbox";
import { outboxFor } from "@/lib/offline/outbox";
import { OUTBOX_KEY, queueingAs } from "@/lib/offline/save";
import { useSessionStore } from "@/stores/session-store";
import { formatDateTime } from "@/utils/format";

const KIND: Record<OperationKind, string> = {
  create: "New",
  update: "Edited",
  delete: "Deleted",
  // A vehicle's archive; other actions name themselves (`verb`).
  action: "Archived",
  upload: "File to upload",
};

const STATUS: Record<Operation["status"], { tone: StatusTone; icon: LucideIcon; label: string }> = {
  pending: { tone: "neutral", icon: CloudUpload, label: "Waiting" },
  syncing: { tone: "neutral", icon: CloudUpload, label: "Waiting" },
  "retry-wait": { tone: "neutral", icon: CloudUpload, label: "Waiting" },
  blocked: { tone: "warning", icon: CircleAlert, label: "Held back" },
  failed: { tone: "destructive", icon: CircleAlert, label: "Couldn't sync" },
  conflict: { tone: "warning", icon: GitCompareArrows, label: "Changed elsewhere" },
};

/** The account's queue; refreshed by every save and sync (refreshCounts). */
async function queued(account: string | undefined): Promise<Operation[]> {
  const userId = queueingAs();
  // Only the signed-in account's, and only while it's the one signed in.
  if (!userId || userId !== account) return [];
  return (await outboxFor(userId).catch(() => null))?.all() ?? [];
}

/**
 * Changes saved on this device that the server hasn't taken yet, above a list (offline.md §7).
 * Their own layer: never merged into the list or its totals, which stay the server's figures.
 * To design: no Stitch screen yet ("Waiting to Sync — Desktop/Mobile"); interim layout from
 * design-system.md (a small card of rows with status badges).
 */
export function WaitingToSync({
  entities,
  recordId,
}: {
  /** Which records: "fuel-entry", "expense"… (the `entity` of the services' saves); all if left out. */
  entities?: string[];
  /** Only changes to this record or belonging to it (a vehicle's fill-ups, an expense's files). */
  recordId?: string;
}) {
  const [reviewing, setReviewing] = useState<Operation | null>(null);
  const title = useId();
  const account = useSessionStore((state) => state.session?.user.id);
  const { data } = useQuery({
    // Per account, so another account never sees this one's list, even for a moment.
    queryKey: [...OUTBOX_KEY, account],
    queryFn: () => queued(account),
    // On the device already: read offline too, and never kept in the query cache.
    networkMode: "always",
    persister: undefined,
  });
  const changes = (data ?? []).filter(
    (op) =>
      (!entities || entities.includes(op.entity)) &&
      (!recordId || op.entityId === recordId || op.refs?.includes(recordId)),
  );
  if (!changes.length) return null;

  return (
    <Card size="sm" role="region" aria-labelledby={title}>
      <CardHeader>
        <CardTitle id={title}>Waiting to sync</CardTitle>
        <CardDescription>
          Saved on this device. {changes.length === 1 ? "It" : "They"} will sync when you're back
          online
          {entities
            ? `, and the figures here will include ${changes.length === 1 ? "it" : "them"} then.`
            : "."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col divide-y">
          {changes.map((op) => {
            const status = STATUS[op.status];
            return (
              <li key={op.opId} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{op.label}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {op.verb ?? KIND[op.kind]}
                    {op.status === "blocked" && op.blockedBy && ` · Waits for ${op.blockedBy}`}
                  </p>
                </div>
                <StatusBadge tone={status.tone} icon={status.icon} label={status.label} />
                {(op.status === "failed" || op.status === "conflict") && (
                  <Button variant="outline" size="sm" onClick={() => setReviewing(op)}>
                    Review
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </CardContent>
      {reviewing && (
        <ReviewChange
          key={reviewing.opId}
          op={reviewing}
          onOpenChange={(open) => !open && setReviewing(null)}
        />
      )}
    </Card>
  );
}

/** The last changes the server took from this device, newest first (Sync centre). */
export function RecentlySynced({ changes }: { changes: Synced[] }) {
  const title = useId();
  if (!changes.length) return null;
  return (
    <Card size="sm" role="region" aria-labelledby={title}>
      <CardHeader>
        <CardTitle id={title}>Recently synced</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col divide-y">
          {changes.map((op) => (
            <li key={op.opId} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm">{op.label}</p>
                <p className="truncate text-xs text-muted-foreground">{op.verb ?? KIND[op.kind]}</p>
              </div>
              <p className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {formatDateTime(new Date(op.syncedAt))}
              </p>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
