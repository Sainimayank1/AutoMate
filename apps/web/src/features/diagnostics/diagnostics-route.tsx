import { FuelType, type Vehicle } from "@automate/shared";
import { Bluetooth, CircleParking, Globe, Info, type LucideIcon } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

import { ConnectionCard } from "./components/connection-card";
import { DiagnosticsLayout } from "./components/diagnostics-layout";

/** Diagnostics overview: connect an OBD-II adapter for the active vehicle (Stitch "Diagnostics"). */
export function Component() {
  return (
    <DiagnosticsLayout tab="overview">
      {(vehicle) => (
        <>
          <VehicleNotice vehicle={vehicle} />
          <div className="grid items-start gap-6 lg:grid-cols-12">
            <ConnectionCard vehicle={vehicle} className="lg:col-span-8" />
            <BeforeYouConnect />
          </div>
        </>
      )}
    </DiagnosticsLayout>
  );
}

/** Generic OBD-II is about the engine: say so where it covers little or nothing. */
function VehicleNotice({ vehicle }: { vehicle: Vehicle }) {
  const text =
    vehicle.fuelType === FuelType.ELECTRIC
      ? "Electric cars mostly don't support generic OBD-II, so this car may not answer. You can still try."
      : vehicle.fuelType === FuelType.HYBRID
        ? "Generic OBD-II covers the engine side only. It can't tell you about the high-voltage battery or inverter."
        : null;
  if (!text) return null;
  return (
    <Alert>
      <Info />
      <AlertDescription>{text}</AlertDescription>
    </Alert>
  );
}

const CHECKLIST: [LucideIcon, string][] = [
  [
    Bluetooth,
    "An ELM327-compatible adapter (Bluetooth LE, Classic Bluetooth paired first, or USB on a computer)",
  ],
  [Globe, "Chrome or Edge on Android, Windows or macOS"],
  [CircleParking, "Park safely with the ignition on"],
];

function BeforeYouConnect() {
  return (
    <Card className="lg:col-span-4">
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          Before you connect
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        <ul className="flex flex-col gap-3">
          {CHECKLIST.map(([Icon, text]) => (
            <li key={text} className="flex items-start gap-2.5">
              <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              {text}
            </li>
          ))}
        </ul>
        <p className="border-t pt-3 text-xs text-muted-foreground">
          Generic OBD-II shows emissions-related engine data; airbags, ABS or body electronics may
          not be available.
        </p>
      </CardContent>
    </Card>
  );
}
