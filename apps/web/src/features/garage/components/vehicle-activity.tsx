import {
  type ActivityArea,
  VEHICLE_ROLE_LABELS,
  type VehicleActivity as Entry,
} from "@automate/shared";
import { History } from "lucide-react";
import { useState } from "react";

import { Pager } from "@/components/common/pager";
import { EmptyState } from "@/components/feedback/empty-state";
import { ErrorState } from "@/components/feedback/error-state";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useVehicleActivity } from "@/features/garage/hooks/use-sharing";
import { formatCurrency, formatDateTime } from "@/utils/format";

const THING: Record<ActivityArea, string> = {
  vehicle: "the vehicle's details",
  sharing: "sharing",
  fuel: "a fill-up",
  expense: "an expense",
  finance: "a budget, loan or recurring payment",
  maintenance: "a maintenance record",
  trips: "a trip",
  documents: "a document",
  diagnostics: "a diagnostic scan",
};

/** "added a fill-up", "changed Sana Iyer's role to Driver". */
function activityText({ action, area, subject, role }: Entry): string {
  const who = subject ?? "someone";
  const as = role ? ` as ${VEHICLE_ROLE_LABELS[role].toLowerCase()}` : "";
  switch (action) {
    case "created":
      return `added ${THING[area]}`;
    case "updated":
      return `edited ${THING[area]}`;
    case "deleted":
      return `deleted ${THING[area]}`;
    case "member.invited":
      return `invited ${who}${as}`;
    case "member.joined":
      return `joined${as}`;
    case "member.declined":
      return "declined an invitation";
    case "member.revoked":
      return `withdrew the invitation to ${who}`;
    case "member.role_changed":
      return `changed ${who}'s role to ${role ? VEHICLE_ROLE_LABELS[role].toLowerCase() : "another"}`;
    case "member.removed":
      return `removed ${who}`;
    case "member.left":
      return "left the vehicle";
    case "transfer.offered":
      return `offered the vehicle to ${who}`;
    case "transfer.declined":
      return "declined the ownership transfer";
    case "transfer.cancelled":
      return "cancelled the ownership transfer";
    case "transfer.completed":
      return "became the owner";
  }
}

/** The vehicle page's Activity tab: who did what, newest first. Stitch "Vehicle Activity — Desktop / Mobile". */
export function VehicleActivityCard({ vehicleId }: { vehicleId: string }) {
  const [page, setPage] = useState(1);
  const activity = useVehicleActivity(vehicleId, page);
  return (
    <Card>
      <CardHeader className="border-b">
        <CardTitle role="heading" aria-level={2}>
          Activity
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {activity.isPending ? (
          <Skeleton className="h-40" />
        ) : activity.isError && !activity.data ? (
          <ErrorState
            title="Couldn't load the activity"
            error={activity.error}
            onRetry={() => void activity.refetch()}
          />
        ) : !activity.data.items.length ? (
          <EmptyState
            icon={History}
            title="Nothing yet"
            description="What you and the people you share this vehicle with add or change shows here."
          />
        ) : (
          <>
            <ol className="divide-y" aria-label="Activity">
              {activity.data.items.map((entry) => (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 first:pt-0"
                >
                  <div className="min-w-0">
                    <p className="text-sm [overflow-wrap:anywhere]">
                      {entry.actor?.name ?? "A former member"} {activityText(entry)}
                    </p>
                    {entry.area !== "sharing" && (entry.subject || entry.amount) && (
                      <p className="text-xs text-muted-foreground tabular-nums [overflow-wrap:anywhere]">
                        {[entry.subject, entry.amount && formatCurrency(entry.amount)]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    )}
                  </div>
                  <time
                    dateTime={entry.createdAt}
                    className="text-xs text-muted-foreground tabular-nums"
                  >
                    {formatDateTime(new Date(entry.createdAt))}
                  </time>
                </li>
              ))}
            </ol>
            <Pager page={page} pageCount={activity.data.meta.totalPages} onPageChange={setPage} />
          </>
        )}
      </CardContent>
    </Card>
  );
}
