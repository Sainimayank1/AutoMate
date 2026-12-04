import { type FreezeFrame, OBD_LIVE_PIDS } from "@automate/shared";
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

import { ecuLabel, formatDistance, formatMinutes, formatWithUnit } from "../live-format";
import { type DtcScan, milOn } from "../obd/dtc-scan";
import { CodesCard } from "./codes-card";

/**
 * Stitch "Diagnostics — Fault codes" / "— Scan details": the summary strip, the codes and the
 * side cards, for a scan just read or a saved one. `lead` goes above the codes, `aside` first in
 * the side column and `asideEnd` last. `codeAction` adds a control to each code (saved scans).
 */
export function ScanResults({
  scan,
  scanning = false,
  lead,
  aside,
  asideEnd,
  codeAction,
}: {
  scan: DtcScan;
  scanning?: boolean;
  lead?: ReactNode;
  aside?: ReactNode;
  asideEnd?: ReactNode;
  codeAction?: (code: string) => ReactNode;
}) {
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
        <div className="flex flex-col gap-6 lg:col-span-8">
          {lead}
          <CodesCard scan={scan} scanning={scanning} codeAction={codeAction} />
        </div>
        <div className="flex flex-col gap-4 lg:col-span-4">
          {aside}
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
          {asideEnd}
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
  const read = (pid: number) => scan.counters[pid] !== undefined;
  const value = (pid: number, format: (value: number) => string) => {
    const result = scan.counters[pid];
    return typeof result === "number" ? format(result) : "—";
  };
  const rows: Row[] = [];
  if (read(0x31)) rows.push({ label: "Distance", value: value(0x31, formatDistance) });
  if (read(0x4e)) rows.push({ label: "Time", value: value(0x4e, formatMinutes) });
  if (read(0x30)) rows.push({ label: "Warm-ups", value: value(0x30, formatNumber) });
  if (read(0x21) || read(0x4d)) {
    const parts = [
      read(0x21) && value(0x21, formatDistance),
      read(0x4d) && value(0x4d, formatMinutes),
    ].filter(Boolean);
    rows.push({ label: "With the check-engine light on", value: parts.join(" · ") });
  }
  return rows;
}
