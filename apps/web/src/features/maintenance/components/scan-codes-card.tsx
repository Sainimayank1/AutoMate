import { type DiagnosticCodeHistory, dtcUrgency } from "@automate/shared";
import { ArrowRight } from "lucide-react";
import { Link } from "react-router";

import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  logRepairPath,
  recordPath,
  repairText,
  URGENCY_BADGE,
} from "@/features/diagnostics/constants";
import { useDiagnosticCodes } from "@/features/diagnostics/hooks/use-diagnostic-scans";
import { useCodeDescription } from "@/features/diagnostics/hooks/use-dtc-library";
import { formatDateTime } from "@/utils/format";

/**
 * Stitch "Maintenance — Fault codes": the codes the latest saved scan reported, each with
 * "Log repair". Observations only: nothing here is a service record until the user saves one.
 * Hidden while loading, on error and when the latest scan reported none.
 */
export function ScanCodesCard({ vehicleId }: { vehicleId: string }) {
  // The same query as the record form's code choices: one request for both.
  const codes = (useDiagnosticCodes(vehicleId, { pageSize: 100 }).data?.items ?? []).filter(
    (item) => item.inLatestScan,
  );
  if (codes.length === 0) return null;
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle>From the latest scan</CardTitle>
        <Link
          to="/diagnostics/history"
          className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
        >
          View in diagnostics
          <ArrowRight className="size-4" aria-hidden />
        </Link>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">
          Codes the car reported in the scan of{" "}
          <span className="font-mono text-foreground tabular-nums">
            {formatDateTime(new Date(codes[0]!.lastSeenAt))}
          </span>
          . Have them checked; log the repair when it&apos;s done.
        </p>
        <ul className="flex flex-col gap-2">
          {codes.map((item) => (
            <CodeRow key={item.code} item={item} vehicleId={vehicleId} />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function CodeRow({ item, vehicleId }: { item: DiagnosticCodeHistory; vehicleId: string }) {
  const { description, title } = useCodeDescription(item.code);
  // The light only changes the reason's wording; the level comes from the code and its kinds.
  const urgency = dtcUrgency(item.code, item.kinds, null);
  const badge = URGENCY_BADGE[urgency.level];
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/40 p-3.5">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <span className="font-mono text-base tabular-nums">{item.code}</span>
          <span className={description?.known ? "text-sm" : "text-sm text-muted-foreground"}>
            {title}
          </span>
        </div>
        {item.repair ? (
          <p className="text-xs text-muted-foreground">
            <Link
              to={recordPath(vehicleId, item.repair)}
              className="font-medium text-foreground hover:underline"
            >
              {item.repair.title}
            </Link>{" "}
            · {repairText(item.repair)}
          </p>
        ) : (
          <StatusBadge
            tone={badge.tone}
            icon={badge.icon}
            label={urgency.label}
            className="w-fit"
          />
        )}
      </div>
      <Button variant="outline" size="sm" asChild>
        <Link to={logRepairPath(item.code)} aria-label={`Log repair for ${item.code}`}>
          Log repair
        </Link>
      </Button>
    </li>
  );
}
