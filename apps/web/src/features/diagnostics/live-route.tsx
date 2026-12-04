import { OBD_LIVE_PIDS, OBD_PID_SPEED, type ObdPid, type Vehicle } from "@automate/shared";
import {
  CircleCheck,
  CirclePause,
  FlaskConical,
  Info,
  ScanLine,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";

import { GaugeRing } from "@/components/common/gauge-ring";
import { StatusBadge } from "@/components/common/status-badge";
import { EmptyState } from "@/components/feedback/empty-state";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { formatNumber } from "@/utils/format";

import { DiagnosticsLayout } from "./components/diagnostics-layout";
import { SensorDetail } from "./components/sensor-detail";
import { SensorsCard } from "./components/sensors-card";
import { TRANSPORT_LABELS } from "./constants";
import { displayUnit, displayValue, formatWithUnit, GAUGE_PIDS, readingView } from "./live-format";
import type { PidReading } from "./obd/obd-client";
import { measuredRate, useLiveStore } from "./stores/live-store";
import { type ConnectedAdapter, useObdStore } from "./stores/obd-store";

const definitionOf = (pid: number) => OBD_LIVE_PIDS.find((item) => item.pid === pid)!;

/** The gauges' full scale, in the units the car reports. */
const GAUGE_MAX: Record<number, number> = { 0x0c: 8000, 0x05: 130, 0x0d: 200 };

/** Diagnostics live data (phase 2), from the Stitch "Diagnostics — Live data" screens. */
export function Component() {
  return (
    <DiagnosticsLayout tab="live">
      {(vehicle) => <LiveContent vehicle={vehicle} />}
    </DiagnosticsLayout>
  );
}

function LiveContent({ vehicle }: { vehicle: Vehicle }) {
  const connection = useObdStore((state) => state.connection);
  if (connection.state !== "connected") {
    return (
      <EmptyState
        className="rounded-xl border"
        icon={ScanLine}
        title="Connect an adapter to see live data"
        action={
          <Button asChild>
            <Link to="/diagnostics">Go to overview</Link>
          </Button>
        }
      />
    );
  }
  if (connection.adapter.vehicleId !== vehicle.id) {
    return (
      <Alert className="border-warning/40 bg-warning/10 text-warning">
        <TriangleAlert />
        <AlertDescription className="text-warning">
          The adapter was connected while another vehicle was selected, so its readings belong to
          that car. Switch back to it, or disconnect on the Overview tab.
        </AlertDescription>
      </Alert>
    );
  }
  return <LiveData adapter={connection.adapter} />;
}

/** The clock for ages and staleness, ticking each second. */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function LiveData({ adapter }: { adapter: ConnectedAdapter }) {
  const start = useLiveStore((state) => state.start);
  const stop = useLiveStore((state) => state.stop);
  const paused = useLiveStore((state) => state.paused);
  const setPaused = useLiveStore((state) => state.setPaused);
  const readings = useLiveStore((state) => state.readings);
  const history = useLiveStore((state) => state.history);
  const replies = useLiveStore((state) => state.replies);
  const now = useNow();
  const isMobile = useIsMobile();
  const [selected, setSelected] = useState<number | null>(() => (isMobile ? null : 0x0c));

  // Reads only while this page is open and the tab visible.
  useEffect(() => {
    const onVisibility = () => (document.hidden ? stop() : start());
    start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      stop();
    };
  }, [start, stop]);

  const speed = readings[OBD_PID_SPEED];
  const moving = speed?.state === "valid" && speed.value > 0 ? speed.value : null;
  const rate = paused ? null : measuredRate(replies.filter((at) => at > now - 5_000));
  const detail =
    selected === null ? null : (
      <SensorDetail
        definition={definitionOf(selected)}
        ecus={adapter.supported.get(selected) ?? []}
        reading={readings[selected]}
        samples={history[selected] ?? []}
        now={now}
        onClose={isMobile ? undefined : () => setSelected(null)}
      />
    );

  return (
    <>
      <Card size="sm">
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <StatusBadge tone="success" icon={CircleCheck} label="Connected" />
            <span className="text-xs text-muted-foreground">
              {TRANSPORT_LABELS[adapter.transport]} · {adapter.protocol.name}
            </span>
          </div>
          <div className="flex items-center gap-4">
            <span className="font-mono text-xs tabular-nums">
              {paused
                ? "Paused"
                : rate === null
                  ? "Reading…"
                  : `≈ ${formatNumber(rate, { maxFractionDigits: rate < 10 ? 1 : 0 })} readings/s`}
            </span>
            <Button variant="outline" size="sm" onClick={() => setPaused(!paused)}>
              {paused ? "Resume" : "Pause"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {adapter.transport === "SIMULATED" && (
        <Alert>
          <FlaskConical />
          <AlertDescription>
            Simulated adapter: these aren&apos;t readings from your car, and nothing from it is
            saved.
          </AlertDescription>
        </Alert>
      )}
      {!adapter.supported.has(OBD_PID_SPEED) && (
        <Alert>
          <Info />
          <AlertDescription>
            This car doesn&apos;t report its speed, so live data can&apos;t pause by itself while it
            moves. Read it only while parked.
          </AlertDescription>
        </Alert>
      )}

      {moving !== null ? (
        <Card size="sm">
          <CardContent className="flex items-center gap-3" role="status">
            <CirclePause aria-hidden className="size-5 shrink-0 text-muted-foreground" />
            <p className="text-sm">
              Live data paused: the car reports{" "}
              <span className="font-mono tabular-nums">
                {formatWithUnit(definitionOf(OBD_PID_SPEED), moving)}
              </span>
              . It resumes when the car stops.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3 md:gap-4">
            {GAUGE_PIDS.map((pid) => (
              <Gauge
                key={pid}
                definition={definitionOf(pid)}
                supported={adapter.supported.has(pid)}
                reading={readings[pid]}
                now={now}
                selected={selected === pid}
                onSelect={() => setSelected(pid)}
              />
            ))}
          </div>
          <div className="grid items-start gap-6 lg:grid-cols-12">
            <SensorsCard
              supported={adapter.supported}
              readings={readings}
              now={now}
              selected={selected}
              onSelect={setSelected}
              className={!isMobile && detail ? "lg:col-span-8" : "lg:col-span-12"}
            />
            {!isMobile && detail && (
              <Card className="lg:col-span-4">
                <CardContent>{detail}</CardContent>
              </Card>
            )}
          </div>
        </>
      )}

      {isMobile && (
        <Sheet open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
          <SheetContent side="bottom" className="max-h-[85svh] overflow-y-auto p-4">
            <SheetTitle className="sr-only">Sensor details</SheetTitle>
            <SheetDescription className="sr-only">
              The last two minutes of this sensor, kept on this device only.
            </SheetDescription>
            {detail}
          </SheetContent>
        </Sheet>
      )}
    </>
  );
}

function Gauge({
  definition,
  supported,
  reading,
  now,
  selected,
  onSelect,
}: {
  definition: ObdPid;
  supported: boolean;
  reading: PidReading | undefined;
  now: number;
  selected: boolean;
  onSelect: () => void;
}) {
  const view = readingView(definition, supported, reading, now);
  const value = reading?.state === "valid" ? displayValue(definition, reading.value) : null;
  const unit = displayUnit(definition);
  return (
    <Card size="sm" className="py-0">
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={`${definition.name}: ${view.value === null ? view.note : `${view.value} ${unit}`}. Show details`}
        className="flex flex-col items-center gap-1 rounded-xl p-3 outline-none hover:bg-muted/40 focus-visible:ring-[3px] focus-visible:ring-ring/50 md:p-5"
      >
        <GaugeRing
          value={value}
          max={displayValue(definition, GAUGE_MAX[definition.pid] ?? definition.max)}
          label={`${definition.name} ${view.value ?? "—"} ${unit}`}
          className="w-20 md:w-36"
        >
          <span className="font-mono text-base tabular-nums md:text-2xl">{view.value ?? "—"}</span>
          <span className="font-mono text-[10px] text-muted-foreground md:text-xs">{unit}</span>
        </GaugeRing>
        <span className="text-center text-xs font-medium md:text-sm">{definition.name}</span>
        <span className="text-center text-[11px] text-muted-foreground md:text-xs">
          {view.stale ? `Stale · ${view.note}` : view.note}
        </span>
      </button>
    </Card>
  );
}
