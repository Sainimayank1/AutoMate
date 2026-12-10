import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import type { Operation } from "@/lib/offline/outbox";
import { dependentsOf, discard, fix, keepMine, retry } from "@/lib/offline/queue-actions";
import { formatDate, formatDateTime, formatNumber } from "@/utils/format";

/** The API's field names, as the forms call them. */
const LABELS: Record<string, string> = {
  odometerKm: "Odometer reading",
  filledAt: "Date and time",
  registrationNumber: "Registration number",
  fileIds: "Files",
  isFullTank: "Full tank",
  distanceKm: "Distance",
  categoryKey: "Category",
  vehicleId: "Vehicle",
  intervalKm: "Every (km)",
  intervalMonths: "Every (months)",
  dueKm: "Due at (km)",
  lastDoneKm: "Last done at (km)",
  leadKm: "Remind me before (km)",
  leadDays: "Remind me before (days)",
  remindDaysBefore: "Remind me before (days)",
};
const label = (field: string) =>
  LABELS[field] ??
  field
    .replace(/([A-Z])/g, " $1")
    .replace(/^./, (first) => first.toUpperCase())
    .trim();

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T/;

/** A value as the person reads it; the record's own pages show the full details. */
function shown(value: unknown): string {
  if (value === null || value === undefined || value === "") return "Not set";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return formatNumber(value);
  if (Array.isArray(value)) return `${value.length} ${value.length === 1 ? "item" : "items"}`;
  if (typeof value === "string") {
    if (DATE.test(value)) return formatDate(value);
    if (INSTANT.test(value) && !Number.isNaN(Date.parse(value))) return formatDateTime(value);
    return value;
  }
  return "Changed";
}

/** What the change needs from the person, by its state. */
function caseOf(op: Operation) {
  if (op.status === "conflict") {
    if (!op.server) return "deleted" as const;
    return op.kind === "delete" ? ("delete-changed" as const) : ("changed" as const);
  }
  return "failed" as const;
}

/**
 * A change that failed or conflicts, and what to do with it (offline.md §8). Nothing is sent
 * over the server's version unless the person chooses "Keep mine"; dropping the change (and the
 * changes that need it) is asked twice, as it exists only on this device.
 * To design: no Stitch screen yet ("Resolve Change — Desktop/Mobile"); interim from
 * design-system.md, on the shadcn dialog.
 */
export function ReviewChange({
  op,
  onOpenChange,
}: {
  op: Operation;
  onOpenChange: (open: boolean) => void;
}) {
  const kind = caseOf(op);
  const editable = Object.keys(op.lastError?.fieldErrors ?? {}).filter(
    (field) => op.body && field in op.body,
  );
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      editable.map((field) => [field, op.body?.[field] == null ? "" : String(op.body[field])]),
    ),
  );
  const [dropping, setDropping] = useState<Operation[] | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const askToDrop = () => void dependentsOf(op).then(setDropping);

  let title: string;
  let description: string;
  let actions: { label: string; run: () => Promise<unknown>; destructive?: boolean }[];
  switch (kind) {
    case "changed":
      title = "Changed on another device";
      description = op.conflictFields?.length
        ? "This device and another changed the same details. Choose which to keep; the other details are kept from both."
        : "It's being changed on another device right now. Send yours again on its latest version, or keep the server's.";
      actions = [{ label: "Keep mine", run: () => keepMine(op) }];
      break;
    case "delete-changed":
      title = "Changed on another device";
      description = "It was changed on another device after you deleted it here.";
      actions = [{ label: "Delete anyway", run: () => keepMine(op), destructive: true }];
      break;
    case "deleted":
      title = "Deleted on another device";
      description = "It was deleted on another device, so this change can't be saved.";
      actions = [];
      break;
    case "failed":
      title = "Couldn't sync";
      description = op.lastError?.message ?? "The server didn't take this change.";
      actions = [
        editable.length
          ? { label: "Save and sync", run: () => fix(op, values) }
          : { label: op.kind === "create" ? "Send it" : "Try again", run: () => retry(op) },
      ];
  }
  const dropLabel =
    kind === "changed" ? "Keep the server's" : kind === "delete-changed" ? "Keep it" : "Discard";

  return (
    <Dialog open onOpenChange={(open) => !busy && onOpenChange(open)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{dropping ? "Discard this change?" : title}</DialogTitle>
          <DialogDescription>
            {dropping
              ? dropping.length
                ? `${op.label} and ${dropping.length} ${dropping.length === 1 ? "change that needs it are" : "changes that need it are"} only on this device, and can't be brought back.`
                : `${op.label} is only on this device, and can't be brought back.`
              : `${op.label}. ${description}`}
          </DialogDescription>
        </DialogHeader>

        {dropping ? (
          dropping.length > 0 && (
            <ul className="flex flex-col divide-y rounded-lg border text-sm">
              {dropping.map((other) => (
                <li key={other.opId} className="truncate px-3 py-2">
                  {other.label}
                </li>
              ))}
            </ul>
          )
        ) : kind === "changed" && op.conflictFields?.length ? (
          <dl className="flex flex-col divide-y rounded-lg border text-sm">
            {op.conflictFields.map((field) => (
              <div key={field} className="grid gap-1 px-3 py-2 sm:grid-cols-3">
                <dt className="text-muted-foreground">{label(field)}</dt>
                <dd>
                  <span className="block text-xs text-muted-foreground">On this device</span>
                  <span className="tabular-nums">{shown(op.body?.[field])}</span>
                </dd>
                <dd>
                  <span className="block text-xs text-muted-foreground">On the server</span>
                  <span className="tabular-nums">{shown(op.server?.[field])}</span>
                </dd>
              </div>
            ))}
          </dl>
        ) : kind === "failed" && editable.length ? (
          <FieldGroup>
            {editable.map((field) => (
              <Field key={field} data-invalid>
                <FieldLabel htmlFor={`fix-${field}`}>{label(field)}</FieldLabel>
                <Input
                  id={`fix-${field}`}
                  value={values[field] ?? ""}
                  aria-invalid
                  onChange={(event) =>
                    setValues((current) => ({ ...current, [field]: event.target.value }))
                  }
                />
                <FieldError>{op.lastError?.fieldErrors[field]}</FieldError>
              </Field>
            ))}
          </FieldGroup>
        ) : null}

        <DialogFooter>
          {dropping ? (
            <>
              <Button variant="outline" disabled={busy} onClick={() => setDropping(null)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={busy}
                onClick={() => void run(() => discard(op))}
              >
                {busy && <Spinner data-icon="inline-start" />}
                {dropping.length ? `Discard ${dropping.length + 1} changes` : "Discard change"}
              </Button>
            </>
          ) : (
            <>
              <Button
                variant={actions.length ? "outline" : "destructive"}
                disabled={busy}
                onClick={askToDrop}
              >
                {dropLabel}
              </Button>
              {actions.map((action) => (
                <Button
                  key={action.label}
                  variant={action.destructive ? "destructive" : "default"}
                  disabled={busy}
                  onClick={() => void run(action.run)}
                >
                  {busy && <Spinner data-icon="inline-start" />}
                  {action.label}
                </Button>
              ))}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
