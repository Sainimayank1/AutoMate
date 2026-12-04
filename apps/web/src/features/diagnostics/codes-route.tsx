import type { Vehicle } from "@automate/shared";

import { DiagnosticsLayout } from "./components/diagnostics-layout";
import { NotConnected, OtherVehicleAlert, SimulatedAlert } from "./components/notices";
import { SaveScan } from "./components/save-scan";
import { ScanCard } from "./components/scan-card";
import { ScanResults } from "./components/scan-results";
import { useObdStore } from "./stores/obd-store";
import { useScanStore } from "./stores/scan-store";

/** Diagnostics fault codes (phase 3), from the Stitch "Diagnostics — Fault codes" screens. */
export function Component() {
  return (
    <DiagnosticsLayout tab="codes">
      {(vehicle) => <CodesContent vehicle={vehicle} />}
    </DiagnosticsLayout>
  );
}

function CodesContent({ vehicle }: { vehicle: Vehicle }) {
  const connection = useObdStore((state) => state.connection);
  const { scan, adapter: scannedWith, scanning, start } = useScanStore();
  const adapter = connection.state === "connected" ? connection.adapter : null;
  // The last scan stays readable after disconnecting, but only on its own vehicle.
  const own = scannedWith?.vehicleId === vehicle.id;

  if (adapter && adapter.vehicleId !== vehicle.id) return <OtherVehicleAlert />;
  if (!adapter && !(scan && own)) {
    return <NotConnected title="Connect an adapter to scan for fault codes" />;
  }
  const simulated = (own && scan ? scannedWith : adapter)?.transport === "SIMULATED";
  return (
    <div className="flex flex-col gap-6">
      {simulated && <SimulatedAlert />}
      <ScanCard
        scan={own ? scan : null}
        scanning={own && scanning}
        canScan={adapter !== null}
        onScan={start}
      />
      {own && <SaveScan vehicle={vehicle} />}
      {own && scan && <ScanResults scan={scan} scanning={scanning} />}
    </div>
  );
}
