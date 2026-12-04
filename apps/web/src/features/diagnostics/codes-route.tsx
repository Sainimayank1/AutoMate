import { OBD_LIVE_PIDS, type Vehicle } from "@automate/shared";
import { cn } from "cn";
import type { ReactNode } from "react";

import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatNumber } from "@/utils/format";

import { CodesCard } from "./components/codes-card";
import { DiagnosticsLayout } from "./components/diagnostics-layout";
import { NotConnected, OtherVehicleAlert, SimulatedAlert } from "./components/notices";
import { ScanCard } from "./components/scan-card";
import { ecuLabel, formatDistance, formatMinutes, formatWithUnit } from "./live-format";
import { type DtcScan, type FreezeFrame, milOn } from "./obd/dtc-scan";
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
  const { scan, vehicleId, transport, scanning, start } = useScanStore();
  const adapter = connection.state === "connected" ? connection.adapter : null;
  // The last scan stays readable after disconnecting, but only on its own vehicle.
  const own = vehicleId === vehicle.id;

  if (adapter && adapter.vehicleId !== vehicle.id) return <OtherVehicleAlert />;
  if (!adapter && !(scan && own)) {
    return <NotConnected title="Connect an adapter to scan for fault codes" />;
  }
  const simulated = (own && scan ? transport : adapter?.transport) === "SIMULATED";
  return (
    <div className="flex flex-col gap-6">
      {simulated && <SimulatedAlert />}
      <ScanCard
        scan={own ? scan : null}
        scanning={own && scanning}
        canScan={adapter !== null}
        onScan={start}
      />
      {own && scan && <ScanResults scan={scan} scanning={scanning} />}
    </div>
  );
}

function ScanResults({ scan, scanning }: { scan: DtcScan; scanning: boolean }) {
  const monitors = scan.statuses[0]?.monitors.filter(({ state }) => state !== "UNSUPPORTED") ?? [];
  const complete = monitors.filter(({ state }) => state === "COMPLETE").length;
  const light = milOn(scan);
  const codesRead = (["STORED", "PENDING", "PERMANENT"] as const).some(
    (kind) => scan.steps[kind].state === "done",
  );
  const counters = counterRows(scan);

  return (
    <>
      <section aria-label="Scan summary" className="grid grid-cols-3 gap-3 sm:gap-4">
        <Stat label="Check-engine light" short="Check-engine">
          <span className={cn("font-heading", light && "text-warning")}>
            {light === null ? "—" : light ? "On" : "Off"}
          </span>
        </Stat>
        <Stat label="Codes reported" short="Codes">
          <span className="font-mono tabular-nums">
            {codesRead ? formatNumber(new Set(scan.codes.map(({ code }) => code)).size) : "—"}
          </span>
        </Stat>
        <Stat label="Readiness">
          {monitors.length === 0 ? (
            "—"
          ) : (
            <span className="font-mono tabular-nums">
              <span className="sm:hidden">
                {complete} / {monitors.length}
              </span>
              <span className="hidden sm:inline">
                {complete} of {monitors.length} monitors complete
              </span>
            </span>
          )}
        </Stat>
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-12">
        <CodesCard className="lg:col-span-8" scan={scan} scanning={scanning} />
        <div className="flex flex-col gap-4 lg:col-span-4">
          {scan.freezeFrame && <FreezeFrameCard frame={scan.freezeFrame} />}
          {monitors.length > 0 && (
            <FactsCard
              title="Readiness monitors"
              rows={monitors.map(({ name, state }) => ({
                label: name,
                value: state === "COMPLETE" ? "Complete" : "Not complete",
                muted: state !== "COMPLETE",
              }))}
            />
          )}
          {counters.length > 0 && (
            <FactsCard title="Since codes were cleared" rows={counters} mono />
          )}
        </div>
      </div>
    </>
  );
}

function Stat({ label, short, children }: { label: string; short?: string; children: ReactNode }) {
  return (
    <Card size="sm">
      <CardContent className="flex flex-col gap-1">
        <span className="text-xs text-muted-foreground">
          {short ? (
            <>
              <span className="sm:hidden">{short}</span>
              <span className="hidden sm:inline">{label}</span>
            </>
          ) : (
            label
          )}
        </span>
        <span className="text-base sm:text-lg">{children}</span>
      </CardContent>
    </Card>
  );
}

type Row = { label: string; value: string; muted?: boolean };

function FactsCard({
  title,
  rows,
  mono,
  description,
  footer,
  id,
}: {
  title: ReactNode;
  rows: Row[];
  mono?: boolean;
  description?: string;
  footer?: ReactNode;
  id?: string;
}) {
  return (
    <Card size="sm" id={id} className="scroll-mt-20">
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          {title}
        </CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>
        <dl className="flex flex-col divide-y border-y text-sm">
          {rows.map(({ label, value, muted }) => (
            <div key={label} className="flex items-center justify-between gap-3 py-2">
              <dt className="text-muted-foreground">{label}</dt>
              <dd
                className={cn(
                  "text-right whitespace-nowrap",
                  mono && "font-mono tabular-nums",
                  muted && "text-muted-foreground",
                )}
              >
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </CardContent>
      {footer && (
        <CardFooter className="font-mono text-xs text-muted-foreground">{footer}</CardFooter>
      )}
    </Card>
  );
}

function FreezeFrameCard({ frame }: { frame: FreezeFrame }) {
  const rows = frame.values.flatMap(({ pid, value }) => {
    const definition = OBD_LIVE_PIDS.find((item) => item.pid === pid);
    return definition ? [{ label: definition.name, value: formatWithUnit(definition, value) }] : [];
  });
  return (
    <FactsCard
      id="freeze-frame"
      title={
        <>
          Freeze frame · <span className="font-mono tabular-nums">{frame.code}</span>
        </>
      }
      description={
        rows.length > 0
          ? "What the car recorded when it stored the code."
          : "The car kept no values with this code."
      }
      rows={rows}
      mono
      footer={`Stored by ${ecuLabel(frame.ecu)}`}
    />
  );
}

/** The counters the car answered (or "—" with nothing made up when a reply was unusable). */
function counterRows(scan: DtcScan): Row[] {
  const reading = (pid: number) => scan.counters[pid];
  const value = (pid: number, format: (value: number) => string) => {
    const result = reading(pid);
    return result?.state === "valid" ? format(result.value) : "—";
  };
  const rows: Row[] = [];
  if (reading(0x31)) rows.push({ label: "Distance", value: value(0x31, formatDistance) });
  if (reading(0x4e)) rows.push({ label: "Time", value: value(0x4e, formatMinutes) });
  if (reading(0x30)) rows.push({ label: "Warm-ups", value: value(0x30, formatNumber) });
  if (reading(0x21) || reading(0x4d)) {
    const parts = [
      reading(0x21) && value(0x21, formatDistance),
      reading(0x4d) && value(0x4d, formatMinutes),
    ].filter(Boolean);
    rows.push({ label: "With the check-engine light on", value: parts.join(" · ") });
  }
  return rows;
}
