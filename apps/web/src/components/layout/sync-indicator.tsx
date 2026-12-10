import { CircleAlert, CloudOff, CloudUpload, type LucideIcon, RefreshCw } from "lucide-react";
import { Link } from "react-router";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { offlineEnabled } from "@/lib/env";
import { useConnectivityStore } from "@/stores/connectivity-store";
import { type SyncHeadline, syncHeadline, useSyncStore } from "@/stores/sync-store";

const ICONS: Record<SyncHeadline["state"], LucideIcon> = {
  update: CircleAlert,
  "sign-in": CircleAlert,
  review: CircleAlert,
  offline: CloudOff,
  syncing: RefreshCw,
  waiting: CloudUpload,
};

/**
 * The header's word on this device's changes (offline.md §8): offline, syncing, waiting or to
 * review, opening the Sync centre. Says nothing when everything's synced and online.
 * To design: no Stitch screen yet ("Sync Indicator"); interim, a ghost header button with a status
 * icon, its label from 640 px up (phones show the icon; the label stays for screen readers).
 */
export function SyncIndicator() {
  const sync = useSyncStore();
  const connection = useConnectivityStore((state) => state.status);
  const headline = offlineEnabled() ? syncHeadline(sync, connection) : null;
  if (!headline) return null;
  const Icon = ICONS[headline.state];
  const urgent = ["update", "sign-in", "review"].includes(headline.state);

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className={urgent ? "text-warning" : "text-muted-foreground"}
          asChild
        >
          <Link to="/settings/sync">
            <Icon
              aria-hidden
              className={headline.state === "syncing" ? "motion-safe:animate-spin" : undefined}
            />
            <span className="max-sm:sr-only">{headline.label}</span>
          </Link>
        </Button>
      </TooltipTrigger>
      <TooltipContent>{headline.detail}</TooltipContent>
    </Tooltip>
  );
}
