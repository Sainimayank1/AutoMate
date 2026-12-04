import { type DiagnosticScan, OBD_LIVE_PIDS, type Vehicle } from "@automate/shared";
import { cn } from "cn";
import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime, formatNumber } from "@/utils/format";

import { useLatestScan } from "../hooks/use-diagnostic-scans";
import { useObdStore } from "../stores/obd-store";
import { CodeChip } from "./vehicle-diagnostics-card";

/**
 * Stitch "Diagnostics — Overview", "Vehicle health": the latest saved scan at a glance. Supported
 * sensors come from the adapter connected for this car, else from the latest saved scan (it keeps
 * the PIDs the car listed); a simulated adapter's never count. Departure: no "healthy" verdict,
 * only what the scan read.
 */
export function HealthCard({ vehicle, className }: { vehicle: Vehicle; className?: string }) {
  const { scans, latest, codes, recurring } = useLatestScan(vehicle.id);
  const connection = useObdStore((state) => state.connection);
  const adapter =
    connection.state === "connected" &&
    connection.adapter.vehicleId === vehicle.id &&
    connection.adapter.transport !== "SIMULATED"
      ? connection.adapter
      : null;
  const supported = adapter
    ? OBD_LIVE_PIDS.filter(({ pid }) => adapter.supported.has(pid)).length
    : latest
      ? OBD_LIVE_PIDS.filter(({ pid }) => latest.supportedPids.includes(pid)).length
      : null;
  const sensors = (
    <Row label="Supported sensors">
      {supported === null ? (
        <span className="text-muted-foreground">Connect an adapter to see</span>
      ) : (
        <span className="font-mono tabular-nums">
          {formatNumber(supported)} of {formatNumber(OBD_LIVE_PIDS.length)}
        </span>
      )}
    </Row>
  );

  return (
    <Card className={className}>
      <CardHeader className="flex flex-row flex-wrap items-baseline justify-between gap-2">
        <CardTitle role="heading" aria-level={2}>
          Vehicle health
        </CardTitle>
        {latest && <span className="text-xs text-muted-foreground">From latest scan</span>}
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        {scans.isError && !scans.data ? (
          <p className="text-muted-foreground">Couldn&apos;t load the saved scans.</p>
        ) : !scans.data ? (
          <Skeleton className="h-36" />
        ) : !latest ? (
          <>
            <p className="text-muted-foreground">
              No saved scans yet. Scan for codes and save the scan to follow this car over time.
            </p>
            <dl className="flex flex-col gap-3">{sensors}</dl>
            <Button variant="outline" size="sm" className="w-fit" asChild>
              <Link to="/diagnostics/codes">Go to fault codes</Link>
            </Button>
          </>
        ) : (
          <dl className="flex flex-col gap-3">
            <Row label="Check-engine light">
              <span
                className={cn(
                  "font-medium",
                  latest.milOn ? "text-warning" : latest.milOn === null && "text-muted-foreground",
                )}
              >
                {latest.milOn ? "On" : latest.milOn === false ? "Off" : "Not reported"}
              </span>
            </Row>
            <Row label="Codes">
              {codes.length ? (
                <span className="flex flex-wrap justify-end gap-1.5">
                  {codes.map((code) => (
                    <CodeChip key={code} code={code} />
                  ))}
                </span>
              ) : latest.status === "COMPLETE" ? (
                "None"
              ) : (
                <span className="text-muted-foreground">None read</span>
              )}
            </Row>
            <Row label="Latest scan">
              <span className="font-mono tabular-nums">
                {formatDateTime(new Date(latest.scannedAt))}
              </span>
              {changeText(latest) && (
                <span className="block text-xs text-muted-foreground">{changeText(latest)}</span>
              )}
            </Row>
            {recurring.length > 0 && (
              <Row label="Recurring">
                <span className="flex flex-wrap justify-end gap-1.5">
                  {recurring.map((code) => (
                    <CodeChip key={code} code={code} />
                  ))}
                </span>
              </Row>
            )}
            {sensors}
          </dl>
        )}
      </CardContent>
      {latest && (
        <CardFooter className="border-t">
          <Link
            to="/diagnostics/history"
            className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
          >
            View history
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        </CardFooter>
      )}
    </Card>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

/** "2 new since the previous scan"; nothing when there's no comparison. */
function changeText({ changes }: DiagnosticScan) {
  if (!changes) return null;
  const parts = [
    changes.new > 0 && `${formatNumber(changes.new)} new`,
    changes.noLongerReported > 0 && `${formatNumber(changes.noLongerReported)} no longer reported`,
  ].filter(Boolean);
  return `${parts.length ? parts.join(", ") : "No change"} since the previous scan`;
}
