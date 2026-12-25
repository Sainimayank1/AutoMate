import {
  type DiagnosticCodeComparison,
  type DiagnosticScanDetail,
  type DtcKind,
  updateDiagnosticScanSchema,
  type UpdateDiagnosticScanValues,
  type Vehicle,
} from "@automate/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, SearchX, Trash2 } from "lucide-react";
import { useState } from "react";
import { type Control, type Resolver, useForm } from "react-hook-form";
import { Link, useNavigate, useParams } from "react-router";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { FormError } from "@/components/common/form-error";
import { FormField } from "@/components/common/form-field";
import { EmptyState } from "@/components/feedback/empty-state";
import { ErrorState } from "@/components/feedback/error-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useCan } from "@/hooks/use-can";
import { normalizeApiError } from "@/lib/api-error";
import { applyServerErrors } from "@/lib/forms";
import { formatDate, formatDateTime, formatNumber } from "@/utils/format";

import { DiagnosticsLayout } from "./components/diagnostics-layout";
import { StepList } from "./components/scan-card";
import { ScanResults } from "./components/scan-results";
import { logRepairPath, recordPath, TRANSPORT_LABELS } from "./constants";
import { useDeleteScan, useDiagnosticScan, useUpdateScan } from "./hooks/use-diagnostic-scans";
import { useCodeDescription } from "./hooks/use-dtc-library";
import { fromSaved } from "./obd/dtc-scan";
import { protocolName } from "./obd/elm-parse";

const KIND_LABELS: Record<DtcKind, string> = {
  STORED: "Stored",
  PENDING: "Pending",
  PERMANENT: "Permanent",
};

const GROUPS = [
  { change: "NEW", label: "New" },
  { change: "STILL_REPORTED", label: "Still reported" },
  { change: "NO_LONGER_REPORTED", label: "No longer reported" },
] as const;

/** A saved scan (phase 4), from the Stitch "Diagnostics — Scan details" screens. */
export function Component() {
  return (
    <DiagnosticsLayout tab="history">
      {(vehicle) => <ScanDetails vehicle={vehicle} />}
    </DiagnosticsLayout>
  );
}

function ScanDetails({ vehicle }: { vehicle: Vehicle }) {
  const { scanId = "" } = useParams();
  const navigate = useNavigate();
  const can = useCan();
  const query = useDiagnosticScan(vehicle.id, scanId);
  const remove = useDeleteScan();
  const [deleting, setDeleting] = useState(false);

  if (query.isError && !query.data) {
    return normalizeApiError(query.error).code === "NOT_FOUND" ? (
      <EmptyState
        className="rounded-xl border border-dashed"
        icon={SearchX}
        title="Scan not found"
        description="It may have been deleted, or it belongs to another vehicle."
        action={
          <Button variant="outline" asChild>
            <Link to="/diagnostics/history">Back to history</Link>
          </Button>
        }
      />
    ) : (
      <ErrorState
        title="Couldn't load the scan"
        error={query.error}
        onRetry={() => void query.refetch()}
      />
    );
  }
  if (!query.data) {
    return (
      <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading scan">
        <Skeleton className="h-16 w-80" />
        <Skeleton className="h-20 rounded-xl" />
        <Skeleton className="h-72 rounded-xl" />
      </div>
    );
  }

  const scan = query.data;
  const adapter = [
    scan.adapterName,
    TRANSPORT_LABELS[scan.transport],
    scan.adapterVersion && `reports ${scan.adapterVersion}`,
    protocolName(scan.protocol),
  ].filter(Boolean);
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          <Link
            to="/diagnostics/history"
            className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-primary hover:underline"
          >
            <ArrowLeft className="size-4" aria-hidden />
            History
          </Link>
          <h2 className="font-heading text-xl font-medium">
            Scan ·{" "}
            <span className="font-mono tabular-nums">
              {formatDateTime(new Date(scan.scannedAt))}
            </span>
          </h2>
          <p className="text-sm text-muted-foreground">{adapter.join(" · ")}</p>
        </div>
        {can("diagnostics.delete", vehicle.id, scan) && (
          <Button
            variant="outline"
            className="text-destructive hover:text-destructive"
            onClick={() => setDeleting(true)}
          >
            <Trash2 data-icon="inline-start" />
            Delete scan
          </Button>
        )}
      </section>

      <ScanResults
        scan={fromSaved(scan)}
        lead={<ComparisonCard scan={scan} />}
        codeAction={(code) => (
          <Link
            to={logRepairPath(code)}
            className="text-xs font-medium text-primary hover:underline"
            aria-label={`Log repair for ${code}`}
          >
            Log repair
          </Link>
        )}
        aside={
          <NotesCard
            key={scan.id}
            scan={scan}
            readOnly={!can("diagnostics.update", vehicle.id, scan)}
          />
        }
        asideEnd={
          <Card size="sm">
            <CardHeader>
              <CardTitle role="heading" aria-level={2}>
                Scan steps
              </CardTitle>
            </CardHeader>
            <CardContent>
              <StepList steps={scan.steps} />
            </CardContent>
          </Card>
        }
      />

      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title="Delete this scan?"
        description="Its codes leave the history. This can't be undone."
        confirmLabel="Delete scan"
        destructive
        onConfirm={() => remove.mutateAsync(scan).then(() => void navigate("/diagnostics/history"))}
      />
    </div>
  );
}

/** New, still reported and no longer reported codes: never "repaired". */
function ComparisonCard({ scan }: { scan: DiagnosticScanDetail }) {
  const { previous, complete, codes } = scan.comparison;
  return (
    <Card>
      <CardHeader className="flex flex-wrap items-baseline justify-between gap-2">
        <CardTitle role="heading" aria-level={2}>
          Since the previous scan
        </CardTitle>
        {previous && (
          <p className="text-sm text-muted-foreground">
            Compared with the scan of{" "}
            <Link
              to={`/diagnostics/history/${previous.id}`}
              className="font-mono text-foreground tabular-nums hover:underline"
            >
              {formatDateTime(new Date(previous.scannedAt))}
            </Link>
          </p>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {!previous && (
          <p className="text-sm text-muted-foreground">
            First saved scan: nothing to compare with yet.
          </p>
        )}
        {previous && !complete && (
          <p className="text-sm text-muted-foreground">
            This scan couldn't read every code list, so missing codes aren't compared.
          </p>
        )}
        {previous && codes.length === 0 && complete && (
          <p className="text-sm text-muted-foreground">
            No codes in this scan or the previous one.
          </p>
        )}
        {previous &&
          GROUPS.map(({ change, label }) => {
            const items = codes.filter((item) => item.change === change);
            if (items.length === 0) return null;
            return (
              <section
                key={change}
                aria-label={label}
                className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3.5"
              >
                <h3 className="text-xs font-medium text-muted-foreground">{label}</h3>
                {items.map((item) => (
                  <ComparedCode key={item.code} item={item} vehicleId={scan.vehicleId} />
                ))}
              </section>
            );
          })}
      </CardContent>
    </Card>
  );
}

function ComparedCode({ item, vehicleId }: { item: DiagnosticCodeComparison; vehicleId: string }) {
  const { title, description } = useCodeDescription(item.code);
  const gone = item.change === "NO_LONGER_REPORTED";
  const record = [
    item.streak > 1 && `${formatNumber(item.streak)} scans in a row`,
    item.recurring && "recurring",
  ].filter(Boolean);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="font-mono text-base tabular-nums">{item.code}</span>
          <span className={description?.known ? "text-sm" : "text-sm text-muted-foreground"}>
            {title}
          </span>
        </div>
        {!gone && (
          <span className="flex flex-wrap items-center gap-2">
            {record.length > 0 && (
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {record.join(" · ")}
              </span>
            )}
            {item.kinds.map((kind) => (
              <Badge key={kind} variant="outline">
                {KIND_LABELS[kind]}
              </Badge>
            ))}
          </span>
        )}
      </div>
      {item.repair ? (
        <p className="text-xs text-muted-foreground">
          {gone ? "Not reported in this scan, after the " : "Still reported after the "}
          <Link
            to={recordPath(vehicleId, item.repair)}
            className="font-medium text-foreground hover:underline"
          >
            repair logged on {formatDate(item.repair.serviceDate)}
          </Link>
          {gone ? ". One scan alone doesn't confirm the fix." : "."}
        </p>
      ) : (
        gone && (
          <p className="text-xs text-muted-foreground">
            Not reported in this scan. That alone doesn't mean it's repaired.
          </p>
        )
      )}
    </div>
  );
}

type NotesForm = { notes: string };

function NotesCard({ scan, readOnly }: { scan: DiagnosticScanDetail; readOnly: boolean }) {
  const update = useUpdateScan(scan.vehicleId, scan.id);
  const form = useForm<NotesForm, unknown, UpdateDiagnosticScanValues>({
    resolver: zodResolver(updateDiagnosticScanSchema) as unknown as Resolver<
      NotesForm,
      unknown,
      UpdateDiagnosticScanValues
    >,
    defaultValues: { notes: scan.notes ?? "" },
  });
  const { isSubmitting, isDirty, errors } = form.formState;
  // FormField reads the input values; the resolver's output type isn't its concern.
  const control = form.control as unknown as Control<NotesForm>;
  const submit = form.handleSubmit(async (values) => {
    try {
      const saved = await update.mutateAsync(values);
      // Kept on this device (offline): what was typed is what will sync.
      form.reset({ notes: (saved ?? values).notes ?? "" });
    } catch (error) {
      applyServerErrors(form.setError, error);
    }
  });

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          Notes
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form noValidate onSubmit={submit} className="flex flex-col gap-3">
          <FormError message={errors.root?.server?.message} />
          <FormField
            control={control}
            name="notes"
            label="Notes about this scan"
            optional
            render={(field) => <Textarea {...field} rows={3} readOnly={readOnly} />}
          />
          {!readOnly && (
            <Button
              type="submit"
              variant="outline"
              className="self-end"
              disabled={!isDirty || isSubmitting}
            >
              {isSubmitting && <Spinner data-icon="inline-start" />}
              Save notes
            </Button>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
