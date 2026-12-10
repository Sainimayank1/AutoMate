import { useQuery } from "@tanstack/react-query";
import { CircleCheck, Info, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";

import { InstallHint } from "@/components/common/install-hint";
import { PageContainer } from "@/components/common/page-container";
import { PageHeader } from "@/components/common/page-header";
import { RecentlySynced, WaitingToSync } from "@/components/common/waiting-to-sync";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { outboxFor, waitingElsewhere } from "@/lib/offline/outbox";
import { lastWarmUp } from "@/lib/offline/query-cache";
import { LOW_STORAGE, OUTBOX_KEY, queueingAs } from "@/lib/offline/save";
import { useConnectivityStore } from "@/stores/connectivity-store";
import { useSessionStore } from "@/stores/session-store";
import { syncHeadline, useSyncStore } from "@/stores/sync-store";
import { formatDateTime, formatFileSize } from "@/utils/format";

const RECENT_SHOWN = 10;

/** What this device holds for the account: read from the device, never from the server. */
async function onThisDevice(account: string | undefined) {
  const userId = queueingAs();
  const kept = !!userId && userId === account;
  const outbox = kept ? await outboxFor(userId).catch(() => null) : null;
  const [recent, warmedUp, storage, persisted, elsewhere] = await Promise.all([
    outbox?.recent() ?? [],
    kept ? lastWarmUp() : 0,
    navigator.storage?.estimate?.().catch(() => null) ?? null,
    navigator.storage?.persisted?.().catch(() => false) ?? false,
    account ? waitingElsewhere(account) : 0,
  ]);
  const low = !!storage?.quota && (storage.usage ?? 0) / storage.quota >= LOW_STORAGE;
  return { kept, recent, warmedUp, used: storage?.usage, low, persisted, elsewhere };
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right">{children}</dd>
    </div>
  );
}

/**
 * `/settings/sync`, the Sync centre (offline.md §8): how this device stands with the server, every
 * change waiting or needing the person (with Review), the last ones synced, when the offline copies
 * were last updated and the storage they take. To design: no Stitch screen yet ("Sync Centre —
 * Desktop/Mobile"); interim layout from design-system.md and the settings pages.
 */
export function Component() {
  const account = useSessionStore((state) => state.session?.user.id);
  const sync = useSyncStore();
  const connection = useConnectivityStore((state) => state.status);
  const device = useQuery({
    // Under the queue's key: every save and sync refreshes it (refreshCounts).
    queryKey: [...OUTBOX_KEY, account, "device"],
    queryFn: () => onThisDevice(account),
    networkMode: "always",
    persister: undefined,
  });
  const headline = syncHeadline(sync, connection);
  const lastSynced = device.data?.recent[0]?.syncedAt ?? sync.lastSyncedAt;
  const canSync = !!device.data?.kept && connection === "online" && !sync.paused && !sync.syncing;

  const syncNow = async () => {
    const { syncNow } = await import("@/lib/offline/sync-engine");
    await syncNow({ force: true });
  };

  return (
    <PageContainer>
      <PageHeader
        title="Sync centre"
        description="What's saved on this device, and what's still to reach AutoMate"
        actions={
          sync.paused === "update" ? (
            <Button onClick={() => window.location.reload()}>
              <RefreshCw data-icon="inline-start" />
              Reload to update
            </Button>
          ) : (
            <Button onClick={() => void syncNow()} disabled={!canSync}>
              <RefreshCw
                data-icon="inline-start"
                className={sync.syncing ? "motion-safe:animate-spin" : undefined}
              />
              {sync.syncing ? "Syncing…" : "Sync now"}
            </Button>
          )
        }
      />
      <InstallHint />
      {device.data && !device.data.kept && (
        <Alert role="status">
          <Info />
          <AlertDescription>
            Changes can wait on this device only when you sign in with "Keep me signed in". Until
            then, saving needs a connection.
          </AlertDescription>
        </Alert>
      )}
      {!!device.data?.elsewhere && (
        <Alert role="status">
          <Info />
          <AlertDescription>
            {device.data.elsewhere === 1 ? "Another account has" : "Other accounts have"} changes
            waiting on this device. They'll sync when that account signs in here again.
          </AlertDescription>
        </Alert>
      )}

      <Card size="sm">
        <CardHeader>
          <CardTitle>This device</CardTitle>
        </CardHeader>
        <CardContent>
          {device.isPending ? (
            <div className="flex flex-col gap-3" aria-busy>
              <Skeleton className="h-5" />
              <Skeleton className="h-5" />
              <Skeleton className="h-5" />
            </div>
          ) : (
            <dl className="divide-y">
              <Row label="Status">
                {headline ? (
                  <span className={headline.state === "review" ? "text-warning" : undefined}>
                    {headline.detail}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5">
                    <CircleCheck aria-hidden className="size-4 text-success" />
                    Everything is synced
                  </span>
                )}
              </Row>
              <Row label="Last synced">
                <span className="tabular-nums">
                  {lastSynced ? formatDateTime(new Date(lastSynced)) : "Not yet"}
                </span>
              </Row>
              <Row label="Offline copies updated">
                <span className="tabular-nums">
                  {device.data?.warmedUp
                    ? formatDateTime(new Date(device.data.warmedUp))
                    : "Not yet"}
                </span>
              </Row>
              {device.data?.used !== undefined && (
                <Row label="Storage">
                  <span className="tabular-nums">{formatFileSize(device.data.used)} used</span>
                  {device.data.low ? (
                    <span className="block text-xs text-warning">
                      Nearly full: sync soon, or free some space on this device.
                    </span>
                  ) : (
                    <span className="block text-xs text-muted-foreground">
                      {device.data.persisted
                        ? "Kept: the browser won't clear it to free space."
                        : "The browser may clear it when the device runs low on space."}
                    </span>
                  )}
                </Row>
              )}
            </dl>
          )}
        </CardContent>
      </Card>

      <WaitingToSync />
      <RecentlySynced changes={device.data?.recent.slice(0, RECENT_SHOWN) ?? []} />
    </PageContainer>
  );
}
