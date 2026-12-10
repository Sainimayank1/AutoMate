import {
  codesComplete,
  type DiagnosticCodeHistory,
  type DiagnosticScan,
  type Vehicle,
} from "@automate/shared";
import { cn } from "cn";
import { ChevronRight, Circle, History, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import { Pager } from "@/components/common/pager";
import { StatusBadge } from "@/components/common/status-badge";
import { WaitingToSync } from "@/components/common/waiting-to-sync";
import { EmptyState } from "@/components/feedback/empty-state";
import { ErrorState } from "@/components/feedback/error-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate, formatDateTime, formatNumber } from "@/utils/format";

import { DiagnosticsLayout } from "./components/diagnostics-layout";
import { logRepairPath, recordPath, repairText, TRANSPORT_LABELS } from "./constants";
import { useDiagnosticCodes, useDiagnosticScans } from "./hooks/use-diagnostic-scans";
import { useCodeDescription } from "./hooks/use-dtc-library";

/** Diagnostics history (phase 4), from the Stitch "Diagnostics — History" screens. */
export function Component() {
  return (
    <DiagnosticsLayout tab="history">
      {(vehicle) => (
        <>
          <WaitingToSync entities={["diagnostic-scan"]} vehicleId={vehicle.id} />
          <HistoryContent vehicle={vehicle} />
        </>
      )}
    </DiagnosticsLayout>
  );
}

function HistoryContent({ vehicle }: { vehicle: Vehicle }) {
  const [page, setPage] = useState(1);
  const scans = useDiagnosticScans(vehicle.id, { page });

  if (scans.isError && !scans.data) {
    return (
      <ErrorState
        title="Couldn't load the saved scans"
        error={scans.error}
        onRetry={() => void scans.refetch()}
      />
    );
  }
  if (!scans.data) {
    return (
      <div className="grid gap-6 lg:grid-cols-12" aria-busy="true" aria-label="Loading">
        <Skeleton className="h-72 rounded-xl lg:col-span-8" />
        <Skeleton className="h-72 rounded-xl lg:col-span-4" />
      </div>
    );
  }
  if (scans.data.meta.total === 0) {
    return (
      <EmptyState
        className="rounded-xl border border-dashed"
        icon={History}
        title="No saved scans yet"
        description="Scan for codes on the Fault codes tab, then save the scan to keep its history."
        action={
          <Button asChild>
            <Link to="/diagnostics/codes">Go to fault codes</Link>
          </Button>
        }
      />
    );
  }
  const { items, meta } = scans.data;
  return (
    <div className="grid items-start gap-6 lg:grid-cols-12">
      <Card className="lg:col-span-8">
        <CardHeader className="flex items-center justify-between gap-2">
          <CardTitle role="heading" aria-level={2}>
            Saved scans
          </CardTitle>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {formatNumber(meta.total)} {meta.total === 1 ? "scan" : "scans"}
          </span>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <ul className="-mx-2 flex flex-col divide-y">
            {items.map((scan) => (
              <li key={scan.id}>
                <ScanRow scan={scan} />
              </li>
            ))}
          </ul>
          <Pager page={meta.page} pageCount={meta.totalPages} onPageChange={setPage} />
        </CardContent>
      </Card>
      <CodesOverTime vehicleId={vehicle.id} className="lg:col-span-4" />
    </div>
  );
}

/** The light, as the car reported it; nothing when no ECU answered. */
function LightBadge({ milOn }: { milOn: boolean | null }) {
  if (milOn === null) return null;
  return milOn ? (
    <StatusBadge tone="warning" icon={TriangleAlert} label="Light on" />
  ) : (
    <StatusBadge tone="neutral" icon={Circle} label="Light off" />
  );
}

/** "1 new · 1 no longer reported", or why there's nothing to compare. */
function changesText(scan: DiagnosticScan) {
  if (!scan.changes) {
    return codesComplete(scan.steps) ? "First saved scan" : "Not compared: a code list wasn't read";
  }
  const parts = [
    scan.changes.new > 0 && `${formatNumber(scan.changes.new)} new`,
    scan.changes.noLongerReported > 0 &&
      `${formatNumber(scan.changes.noLongerReported)} no longer reported`,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : "No change since the previous scan";
}

function ScanRow({ scan }: { scan: DiagnosticScan }) {
  const codes = [...new Set(scan.codes.map(({ code }) => code))];
  return (
    <Link
      to={`/diagnostics/history/${scan.id}`}
      className="flex items-center justify-between gap-4 rounded-md px-2 py-3.5 outline-none hover:bg-muted/40 focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <span className="font-mono text-sm tabular-nums">
            {formatDateTime(new Date(scan.scannedAt))}
          </span>
          <span className="text-xs text-muted-foreground">
            {scan.adapterName ?? "Adapter"} · {TRANSPORT_LABELS[scan.transport]}
          </span>
          <LightBadge milOn={scan.milOn} />
          {scan.status === "PARTIAL" && <Badge variant="outline">Partial</Badge>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {codes.length === 0 && (
            <span className="text-xs text-muted-foreground">No codes reported ·</span>
          )}
          {codes.map((code) => (
            <span
              key={code}
              className="rounded-md border bg-muted px-2 py-0.5 font-mono text-xs tabular-nums"
            >
              {code}
            </span>
          ))}
          <span className="text-xs text-muted-foreground">{changesText(scan)}</span>
        </div>
      </div>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </Link>
  );
}

function CodesOverTime({ vehicleId, className }: { vehicleId: string; className?: string }) {
  const [page, setPage] = useState(1);
  const codes = useDiagnosticCodes(vehicleId, { page });
  return (
    <Card size="sm" className={className}>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          Codes over time
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {codes.isError && !codes.data ? (
          <p className="text-sm text-muted-foreground">Couldn't load the codes.</p>
        ) : !codes.data ? (
          <Skeleton className="h-40" />
        ) : codes.data.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">No scan has reported a code.</p>
        ) : (
          <>
            <ul className="flex flex-col divide-y border-y">
              {codes.data.items.map((item) => (
                <CodeRow key={item.code} item={item} vehicleId={vehicleId} />
              ))}
            </ul>
            <Pager
              page={codes.data.meta.page}
              pageCount={codes.data.meta.totalPages}
              onPageChange={setPage}
            />
          </>
        )}
      </CardContent>
    </Card>
  );
}

function CodeRow({ item, vehicleId }: { item: DiagnosticCodeHistory; vehicleId: string }) {
  const { title, description } = useCodeDescription(item.code);
  const seen =
    item.timesSeen === 1
      ? `Seen in 1 scan · ${formatDate(item.lastSeenAt)}`
      : `Seen in ${formatNumber(item.timesSeen)} scans · first ${formatDate(item.firstSeenAt)} · last ${formatDate(item.lastSeenAt)}`;
  return (
    <li className="flex flex-col gap-1.5 py-3">
      <div className="flex items-center justify-between gap-2">
        <span
          className={cn(
            "font-mono text-base tabular-nums",
            !item.inLatestScan && "text-muted-foreground",
          )}
        >
          {item.code}
        </span>
        {item.inLatestScan ? (
          <Badge variant="secondary">In the latest scan</Badge>
        ) : (
          <span className="text-xs text-muted-foreground">Not in the latest scan</span>
        )}
      </div>
      <p className={cn("text-sm", !description?.known && "text-muted-foreground")}>{title}</p>
      <p className="font-mono text-xs text-muted-foreground tabular-nums">{seen}</p>
      {(item.recurring || item.streak > 1) && (
        <div className="flex flex-wrap gap-1.5">
          {item.recurring && <Badge variant="outline">Recurring</Badge>}
          {item.streak > 1 && (
            <Badge variant="outline">{formatNumber(item.streak)} scans in a row</Badge>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        {item.repair && (
          <p className="text-xs text-muted-foreground">
            <Link
              to={recordPath(vehicleId, item.repair)}
              className="font-medium text-foreground hover:underline"
            >
              {item.repair.title}
            </Link>{" "}
            · {repairText(item.repair)}
          </p>
        )}
        <Link
          to={logRepairPath(item.code)}
          className="ml-auto shrink-0 text-xs font-medium text-primary hover:underline"
          aria-label={`Log repair for ${item.code}`}
        >
          Log repair
        </Link>
      </div>
    </li>
  );
}
