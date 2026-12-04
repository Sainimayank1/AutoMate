import type { Vehicle } from "@automate/shared";
import { cn } from "cn";
import {
  Bluetooth,
  BluetoothOff,
  Cable,
  CircleCheck,
  CircleX,
  FlaskConical,
  type LucideIcon,
  RotateCw,
  TriangleAlert,
  Unplug,
} from "lucide-react";
import { type ReactNode, useId, useState } from "react";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { StatusBadge } from "@/components/common/status-badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { formatDateTime, formatNumber } from "@/utils/format";

import { ERROR_COPY, STEP_TEXT, TRANSPORT_LABELS } from "../constants";
import { type ObdCapabilities, obdCapabilities } from "../obd/capabilities";
import type { TransportKind } from "../obd/transport";
import { type ConnectedAdapter, useObdStore } from "../stores/obd-store";

const TRANSPORT_ICONS: Record<TransportKind, LucideIcon> = {
  BLE: Bluetooth,
  SERIAL: Cable,
  SIMULATED: FlaskConical,
};

/** The adapter's connection, in every state, from the Stitch "Diagnostics — Desktop / Mobile". */
export function ConnectionCard({ vehicle, className }: { vehicle: Vehicle; className?: string }) {
  const connection = useObdStore((state) => state.connection);
  const disconnect = useObdStore((state) => state.disconnect);
  const [capabilities] = useState(obdCapabilities);
  const canConnect = Object.values(capabilities.transports).some(Boolean);

  let badge: ReactNode;
  let action: ReactNode = null;
  let body: ReactNode;

  if (!canConnect) {
    badge = <StatusBadge tone="neutral" icon={BluetoothOff} label="Not supported" />;
    body = (
      <p className="text-sm text-muted-foreground">
        {capabilities.secure
          ? "Use Chrome or Edge on Android, Windows or macOS. Browsers on iPhone and iPad, Firefox and Safari can't connect to Bluetooth or USB adapters."
          : "Open AutoMate over a secure (https) connection: browsers only reach Bluetooth and USB adapters from secure pages."}
      </p>
    );
  } else if (connection.state === "idle") {
    badge = <StatusBadge tone="neutral" icon={Unplug} label="Not connected" />;
    body = <ConnectOptions vehicleId={vehicle.id} capabilities={capabilities} />;
  } else if (connection.state === "connecting") {
    badge = (
      <StatusBadge tone="neutral" icon={TRANSPORT_ICONS[connection.transport]} label="Connecting" />
    );
    body = (
      <>
        <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
          <Spinner />
          {STEP_TEXT[connection.step]}
        </p>
        <div>
          <Button variant="outline" className="max-md:w-full" onClick={() => void disconnect()}>
            Cancel
          </Button>
        </div>
      </>
    );
  } else if (connection.state === "connected") {
    const { adapter } = connection;
    const disconnectButton = (className: string) => (
      <Button variant="outline" className={className} onClick={() => void disconnect()}>
        <Unplug data-icon="inline-start" />
        Disconnect
      </Button>
    );
    badge = <StatusBadge tone="success" icon={CircleCheck} label="Connected" />;
    // Desktop: in the card's header; mobile: next to "Last read" (Stitch).
    action = disconnectButton("max-md:hidden");
    body = (
      <>
        {adapter.transport === "SIMULATED" && (
          <Alert>
            <FlaskConical />
            <AlertDescription>
              Simulated adapter: these aren&apos;t readings from your car, and nothing from it is
              saved.
            </AlertDescription>
          </Alert>
        )}
        {adapter.vehicleId !== vehicle.id && (
          <Alert className="border-warning/40 bg-warning/10 text-warning">
            <TriangleAlert />
            <AlertDescription className="text-warning">
              This adapter was connected while another vehicle was selected, so its readings belong
              to that car. Disconnect it before reading this one.
            </AlertDescription>
          </Alert>
        )}
        <AdapterFacts adapter={adapter} />
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            Last read:{" "}
            <span className="font-mono whitespace-nowrap tabular-nums">
              {formatDateTime(adapter.readAt)}
            </span>
          </p>
          {disconnectButton("md:hidden")}
        </div>
      </>
    );
  } else {
    const { code } = connection.error;
    const copy = ERROR_COPY[code];
    const lost = code === "CONNECTION_LOST";
    badge =
      code === "CANCELLED" ? (
        <StatusBadge tone="neutral" icon={Unplug} label="Not connected" />
      ) : (
        <StatusBadge
          tone="destructive"
          icon={lost ? TriangleAlert : CircleX}
          label={lost ? "Connection lost" : "Couldn't connect"}
        />
      );
    body = (
      <>
        {lost ? (
          <p className="text-sm text-muted-foreground" role="alert">
            {copy.description}
          </p>
        ) : (
          <div className="flex flex-col gap-1" role="alert">
            <p className="text-sm font-medium">{copy.title}</p>
            <p className="text-sm text-muted-foreground">{copy.description}</p>
          </div>
        )}
        <ConnectOptions
          vehicleId={vehicle.id}
          capabilities={capabilities}
          reconnect={lost ? connection.transport : undefined}
        />
      </>
    );
  }

  return (
    <Card className={className}>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2.5">
          <CardTitle role="heading" aria-level={2}>
            OBD adapter
          </CardTitle>
          {badge}
        </div>
        <CardDescription>
          Read-only: AutoMate never clears codes or changes settings.
        </CardDescription>
        {action && <CardAction>{action}</CardAction>}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">{body}</CardContent>
    </Card>
  );
}

/** Label and value rows, with a caption under a label where the value needs one. */
function AdapterFacts({ adapter }: { adapter: ConnectedAdapter }) {
  const mono = "font-mono tabular-nums";
  const facts: { label: string; value: ReactNode; caption?: string; className?: string }[] = [
    { label: "Adapter", value: adapter.name },
    { label: "Version", value: adapter.version ? `reports ${adapter.version}` : "Not reported" },
    { label: "Connection", value: TRANSPORT_LABELS[adapter.transport] },
    { label: "Protocol", value: adapter.protocol.name },
    { label: "Control units answering", value: adapter.ecus.join(", "), className: mono },
    {
      label: "Voltage at the OBD port (adapter)",
      value:
        adapter.voltage === null
          ? "—"
          : `${formatNumber(adapter.voltage, { minFractionDigits: 1, maxFractionDigits: 1 })} V`,
      caption: "Measured by the adapter and is not a battery test",
      className: mono,
    },
  ];
  return (
    <dl className="flex flex-col divide-y border-y text-sm">
      {facts.map(({ label, value, caption, className }) => (
        <div key={label} className="flex items-start justify-between gap-3 py-2.5">
          <div className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground">{label}</dt>
            {caption && <p className="text-xs text-muted-foreground">{caption}</p>}
          </div>
          <dd className={cn("text-right", className)}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The ways this browser can connect, listed inline (or one Reconnect for a lost link). The first
 * connect asks the user to confirm parked use.
 */
function ConnectOptions({
  vehicleId,
  capabilities,
  reconnect,
}: {
  vehicleId: string;
  capabilities: ObdCapabilities;
  reconnect?: TransportKind;
}) {
  const connect = useObdStore((state) => state.connect);
  const parkedConfirmed = useObdStore((state) => state.parkedConfirmed);
  const confirmParked = useObdStore((state) => state.confirmParked);
  const [pending, setPending] = useState<TransportKind | null>(null);
  const labelId = useId();
  const kinds = (Object.keys(TRANSPORT_LABELS) as TransportKind[]).filter(
    (kind) => kind !== "SIMULATED" || capabilities.transports.SIMULATED,
  );

  // Straight from the tap: the browser opens its device list only during a user gesture.
  function choose(kind: TransportKind) {
    if (parkedConfirmed) void connect(kind, vehicleId);
    else setPending(kind);
  }

  return (
    <>
      {reconnect ? (
        <div>
          <Button className="max-md:w-full" onClick={() => choose(reconnect)}>
            <RotateCw data-icon="inline-start" />
            Reconnect
          </Button>
        </div>
      ) : (
        <div
          role="group"
          aria-labelledby={labelId}
          className="flex flex-col gap-2 rounded-lg border bg-muted/40 p-3"
        >
          <span id={labelId} className="px-1 text-xs font-medium text-muted-foreground">
            Connect adapter
          </span>
          {kinds.map((kind) => {
            const Icon = TRANSPORT_ICONS[kind];
            const available = capabilities.transports[kind];
            return (
              <Button
                key={kind}
                variant="outline"
                disabled={!available}
                onClick={() => choose(kind)}
                className="h-auto min-h-10 w-full flex-wrap justify-between gap-x-3 gap-y-0.5 py-2 text-left whitespace-normal"
              >
                <span>{TRANSPORT_LABELS[kind]}</span>
                {available ? (
                  <Icon aria-hidden className="text-muted-foreground" />
                ) : (
                  <span className="text-xs font-normal text-muted-foreground">
                    Not available in this browser
                  </span>
                )}
              </Button>
            );
          })}
        </div>
      )}
      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title="Use diagnostics only while parked"
        description="Park in a safe place with the handbrake on and ignition switched on before connecting to the OBD-II port."
        confirmLabel="I'm parked, continue"
        onConfirm={() => {
          confirmParked();
          if (pending) void connect(pending, vehicleId);
        }}
      />
    </>
  );
}
