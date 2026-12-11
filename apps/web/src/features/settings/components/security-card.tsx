import { formatDistanceToNowStrict } from "date-fns";
import { Laptop, Smartphone } from "lucide-react";
import { useState } from "react";

import { Pager } from "@/components/common/pager";
import { ErrorState } from "@/components/feedback/error-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { SettingRow, SettingsSection } from "@/features/settings/components/settings-rows";
import {
  useRevokeOthers,
  useRevokeSession,
  useSessions,
} from "@/features/settings/hooks/use-settings";
import { offlineEnabled } from "@/lib/env";
import { formatDate } from "@/utils/format";

/**
 * The password, signed-in devices, and signing out of them: "all other devices" and "everywhere"
 * side by side, each saying whether this device stays signed in.
 */
export function SecurityCard({
  onChangePassword,
  onSignOutEverywhere,
}: {
  onChangePassword: () => void;
  onSignOutEverywhere: () => void;
}) {
  const [page, setPage] = useState(1);
  const sessions = useSessions(page);
  const revoke = useRevokeSession();
  const revokeOthers = useRevokeOthers();
  const items = sessions.data?.items ?? [];
  const others = (sessions.data?.meta.total ?? 0) > 1;
  return (
    <>
      <SettingsSection>
        <SettingRow
          id="password"
          title="Password"
          description="Changing it signs your other devices out"
          control={
            <Button variant="outline" onClick={onChangePassword}>
              Change password
            </Button>
          }
        />
      </SettingsSection>
      <section id="devices" aria-labelledby="devices-title" className="flex flex-col gap-2">
        <div className="flex flex-col gap-0.5 px-1">
          <h2 id="devices-title" className="text-xs text-muted-foreground">
            Signed-in devices
          </h2>
          <p className="text-xs text-muted-foreground">
            A device stays signed in for 30 days after it was last used, or until the browser closes
            if &ldquo;Keep me signed in&rdquo; was off.
            {offlineEnabled() && " Only devices kept signed in can open AutoMate offline."}
          </p>
        </div>
        {sessions.isError && !sessions.data ? (
          <ErrorState
            title="Couldn't load your devices"
            error={sessions.error}
            onRetry={() => void sessions.refetch()}
          />
        ) : !sessions.data ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <Card className="gap-0 py-0">
            <ul className="flex flex-col divide-y">
              {items.map((session) => (
                <li
                  key={session.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <DeviceIcon device={session.device} />
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 text-sm font-medium">
                        {session.device}
                        {session.current && (
                          <Badge
                            variant="outline"
                            className="border-transparent bg-primary/15 text-primary"
                          >
                            This device
                          </Badge>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {session.current
                          ? "Active now"
                          : `Last active ${formatDistanceToNowStrict(new Date(session.lastUsedAt), { addSuffix: true })}`}
                        {` · signed in ${formatDate(session.createdAt)}`}
                      </p>
                    </div>
                  </div>
                  {!session.current && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="max-md:h-10"
                      disabled={revoke.isPending}
                      onClick={() => revoke.mutate(session.id)}
                      aria-label={`Sign out ${session.device}`}
                    >
                      Sign out
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        )}
        {(sessions.data?.meta.totalPages ?? 0) > 1 && (
          <Pager page={page} pageCount={sessions.data!.meta.totalPages} onPageChange={setPage} />
        )}
      </section>
      <SettingsSection id="sign-out-devices" title="Sign out of devices">
        <SettingRow
          title="All other devices"
          description={
            others
              ? "Every device but this one. You stay signed in here."
              : "Only this device is signed in."
          }
          control={
            <Button
              variant="outline"
              disabled={!others || revokeOthers.isPending}
              onClick={() => revokeOthers.mutate()}
            >
              Sign out of all other devices
            </Button>
          }
        />
        <SettingRow
          title="Everywhere"
          description="Every device, this one included, will need to log in again"
          control={
            <Button variant="outline" onClick={onSignOutEverywhere}>
              Sign out everywhere
            </Button>
          }
        />
      </SettingsSection>
    </>
  );
}

/** Phones and tablets by the name the API gives the device ("Safari on iPhone"). */
function DeviceIcon({ device }: { device: string }) {
  const Icon = /iphone|ipad|android/i.test(device) ? Smartphone : Laptop;
  return <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />;
}
