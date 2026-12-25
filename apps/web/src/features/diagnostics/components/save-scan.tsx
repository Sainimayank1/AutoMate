import type { Vehicle } from "@automate/shared";
import { Save } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { useCan } from "@/hooks/use-can";
import { keptOnDevice } from "@/lib/offline/save";

import { useSaveScan } from "../hooks/use-diagnostic-scans";
import { isFinished, toScanInput } from "../obd/dtc-scan";
import { vinMatches } from "../obd/obd-client";
import { useScanStore } from "../stores/scan-store";

/**
 * Why the car couldn't be confirmed as this vehicle by its VIN (service 09), or null when it was.
 * The VIN is only compared here, never saved.
 */
function vinProblem(vin: string | null, vehicle: Vehicle): string | null {
  const name = vehicle.model;
  if (!vehicle.vin) {
    return `${name} has no VIN in its details, so the car couldn't be confirmed. Add it in Garage to check it next time.`;
  }
  if (!vin) return `The car didn't report its VIN, so it couldn't be confirmed as ${name}.`;
  if (vinMatches(vin, vehicle.vin)) return null;
  return `The car reports VIN ${vin}, which doesn't match ${name}'s (${vehicle.vin}). It may be another car.`;
}

/** "Save to <vehicle>" after a finished scan from a real adapter; the simulator's never is. */
export function SaveScan({ vehicle }: { vehicle: Vehicle }) {
  const { scan, adapter, id, vin, saved, scanning, markSaved } = useScanStore();
  const save = useSaveScan(vehicle.id);
  const can = useCan();
  const [problem, setProblem] = useState<string | null>(null);

  if (!scan || !adapter || !id || scanning || !isFinished(scan)) return null;
  if (adapter.transport === "SIMULATED") return null;
  if (!can("diagnostics.create", vehicle.id)) return null;
  const { transport } = adapter;

  const send = () =>
    save.mutateAsync(toScanInput(scan, { ...adapter, transport }, id)).then((saved) => {
      markSaved();
      if (!keptOnDevice(saved)) toast.success(`Scan saved to ${vehicle.model}.`);
    });
  const start = () => {
    const reason = vinProblem(vin, vehicle);
    if (reason) setProblem(reason);
    else void send().catch(() => undefined);
  };

  return (
    <Card size="sm">
      <CardContent className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {saved
            ? `Saved to ${vehicle.model}'s history.`
            : `Save this scan to ${vehicle.model} to keep it and compare the next one with it.`}
        </p>
        {saved ? (
          <Button variant="outline" asChild>
            <Link to={`/diagnostics/history/${id}`}>View in history</Link>
          </Button>
        ) : (
          <Button onClick={start} disabled={save.isPending}>
            {save.isPending ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Save data-icon="inline-start" />
            )}
            Save to {vehicle.model}
          </Button>
        )}
      </CardContent>
      <ConfirmDialog
        open={problem !== null}
        onOpenChange={(open) => !open && setProblem(null)}
        title={`Save to ${vehicle.model} anyway?`}
        description={problem ?? undefined}
        confirmLabel="Save anyway"
        onConfirm={send}
      />
    </Card>
  );
}
