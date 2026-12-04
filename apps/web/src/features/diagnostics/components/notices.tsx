import { FlaskConical, ScanLine, TriangleAlert } from "lucide-react";
import { Link } from "react-router";

import { EmptyState } from "@/components/feedback/empty-state";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/** Shown wherever the development simulator's data appears. */
export function SimulatedAlert() {
  return (
    <Alert>
      <FlaskConical />
      <AlertDescription>
        Simulated adapter: these aren&apos;t readings from your car, and nothing from it is saved.
      </AlertDescription>
    </Alert>
  );
}

export function OtherVehicleAlert() {
  return (
    <Alert className="border-warning/40 bg-warning/10 text-warning">
      <TriangleAlert />
      <AlertDescription className="text-warning">
        The adapter was connected while another vehicle was selected, so its readings belong to that
        car. Switch back to it, or disconnect on the Overview tab.
      </AlertDescription>
    </Alert>
  );
}

export function NotConnected({ title }: { title: string }) {
  return (
    <EmptyState
      className="rounded-xl border"
      icon={ScanLine}
      title={title}
      action={
        <Button asChild>
          <Link to="/diagnostics">Go to overview</Link>
        </Button>
      }
    />
  );
}
