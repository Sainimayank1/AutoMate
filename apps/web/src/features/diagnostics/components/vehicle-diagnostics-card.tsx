import type { Vehicle } from "@automate/shared";
import { TriangleAlert } from "lucide-react";
import { Link } from "react-router";

import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useActiveVehicleStore } from "@/stores/vehicle-store";
import { formatDateTime } from "@/utils/format";

import { useLatestScan } from "../hooks/use-diagnostic-scans";

/**
 * Stitch "Vehicle Details — Diagnostics": the latest saved scan on the vehicle's Overview tab.
 * Diagnostics works on the active vehicle, so its links make this one active first; an
 * archived vehicle gets no links (it can't be active).
 */
export function VehicleDiagnosticsCard({ vehicle }: { vehicle: Vehicle }) {
  const { scans, latest, codes, recurring } = useLatestScan(vehicle.id);
  const archived = vehicle.archivedAt !== null;
  const open = (to: string, label: string, variant: "outline" | "default") => (
    <Button variant={variant} size="sm" asChild>
      <Link to={to} onClick={() => useActiveVehicleStore.getState().setActiveVehicleId(vehicle.id)}>
        {label}
      </Link>
    </Button>
  );

  return (
    <Card className="lg:col-span-2">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <CardTitle className="font-heading text-base">Diagnostics</CardTitle>
          {latest?.milOn && (
            <StatusBadge tone="warning" icon={TriangleAlert} label="Check-engine light on" />
          )}
        </div>
        {!archived && (
          <div className="flex flex-wrap gap-2">
            {latest && open("/diagnostics/history", "View history", "outline")}
            {open("/diagnostics", "Open diagnostics", latest ? "default" : "outline")}
          </div>
        )}
      </CardHeader>
      <CardContent>
        {scans.isError && !scans.data ? (
          <p className="text-sm text-muted-foreground">Couldn&apos;t load the saved scans.</p>
        ) : !scans.data ? (
          <Skeleton className="h-16" />
        ) : !latest ? (
          <p className="text-sm text-muted-foreground">
            No saved scans yet. Connect an OBD-II adapter in Diagnostics to read this car&apos;s
            fault codes.
          </p>
        ) : (
          <dl className="grid gap-5 sm:grid-cols-3">
            <div className="flex flex-col gap-1">
              <dt className="text-xs text-muted-foreground">Latest saved scan</dt>
              <dd className="font-mono text-sm tabular-nums">
                {formatDateTime(new Date(latest.scannedAt))}
              </dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-xs text-muted-foreground">Codes reported</dt>
              <dd className="flex flex-wrap gap-1.5 text-sm">
                {codes.length
                  ? codes.map((code) => <CodeChip key={code} code={code} />)
                  : latest.status === "COMPLETE"
                    ? "None"
                    : "None read: the scan missed a list"}
              </dd>
            </div>
            {recurring.length > 0 && (
              <div className="flex flex-col gap-1">
                <dt className="text-xs text-muted-foreground">Pattern</dt>
                <dd className="text-sm">
                  <span className="font-mono tabular-nums">{recurring.join(", ")}</span> recurring
                </dd>
              </div>
            )}
          </dl>
        )}
      </CardContent>
    </Card>
  );
}

export function CodeChip({ code }: { code: string }) {
  return (
    <span className="rounded-md border bg-muted/40 px-2 py-0.5 font-mono text-xs tabular-nums">
      {code}
    </span>
  );
}
