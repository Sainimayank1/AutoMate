import { SCAN_STEPS, type ScanStep } from "@automate/shared";
import { cn } from "cn";
import { Circle, CircleAlert, CircleCheck, CircleMinus } from "lucide-react";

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
import { formatDateTime } from "@/utils/format";

import { PROBLEM_TEXT } from "../live-format";
import { type DtcScan, type StepOutcome } from "../obd/dtc-scan";

const STEP_LABELS: Record<ScanStep, string> = {
  STATUS: "Check-engine light and readiness",
  STORED: "Stored codes",
  PENDING: "Pending codes",
  PERMANENT: "Permanent codes",
  FREEZE_FRAME: "Freeze frame",
  COUNTERS: "Since codes were cleared",
};

const RUNNING_TEXT: Record<ScanStep, string> = {
  STATUS: "Reading the check-engine light…",
  STORED: "Reading stored codes…",
  PENDING: "Reading pending codes…",
  PERMANENT: "Reading permanent codes…",
  FREEZE_FRAME: "Reading the freeze frame…",
  COUNTERS: "Reading the counters since codes were cleared…",
};

/** Stitch "Diagnostics — Fault codes": the scan's action and its steps, each with its outcome. */
export function ScanCard({
  scan,
  scanning,
  canScan,
  onScan,
}: {
  scan: DtcScan | null;
  scanning: boolean;
  /** Off when no adapter is connected for this vehicle. */
  canScan: boolean;
  onScan: () => void;
}) {
  const running = scan && SCAN_STEPS.find((step) => scan.steps[step].state === "running");
  const scanned = scan?.finishedAt ? formatDateTime(new Date(scan.finishedAt)) : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          Fault code scan
        </CardTitle>
        <CardDescription>
          Reads the codes your car has stored. Read-only: AutoMate never clears codes.
        </CardDescription>
        <CardAction className="flex items-center gap-3">
          {scanned && (
            <span className="hidden font-mono text-xs whitespace-nowrap text-muted-foreground tabular-nums sm:inline">
              Scanned {scanned}
            </span>
          )}
          <Button
            variant={scan ? "outline" : "default"}
            disabled={!canScan || scanning}
            onClick={onScan}
          >
            {scanning && <Spinner data-icon="inline-start" />}
            {scanning ? "Scanning" : scan ? "Scan again" : "Scan for codes"}
          </Button>
        </CardAction>
      </CardHeader>
      {(scan || !canScan) && (
        <CardContent className="flex flex-col gap-3">
          {scanned && (
            <span className="font-mono text-xs text-muted-foreground tabular-nums sm:hidden">
              Scanned {scanned}
            </span>
          )}
          {!canScan && (
            <p className="text-sm text-muted-foreground">
              Connect the adapter on the Overview tab to scan again.
            </p>
          )}
          {scan && (
            <StepList
              steps={scan.steps}
              className="grid-cols-2 border-t pt-3 sm:grid-cols-3 lg:grid-cols-6"
            />
          )}
          <span role="status" className="sr-only">
            {running ? RUNNING_TEXT[running] : scanned ? `Scan finished ${scanned}` : ""}
          </span>
        </CardContent>
      )}
    </Card>
  );
}

/** Each step with its outcome. */
export function StepList({
  steps,
  className,
}: {
  steps: Record<ScanStep, StepOutcome>;
  className?: string;
}) {
  return (
    <ul className={cn("grid gap-3", className)}>
      {SCAN_STEPS.map((step) => (
        <Step key={step} label={STEP_LABELS[step]} outcome={steps[step]} />
      ))}
    </ul>
  );
}

function Step({ label, outcome }: { label: string; outcome: StepOutcome }) {
  const note =
    outcome.state === "unsupported"
      ? "Not supported by this car"
      : outcome.state === "failed"
        ? PROBLEM_TEXT[outcome.problem]
        : null;
  const muted = outcome.state === "waiting" || outcome.state === "unsupported";
  const icon = {
    waiting: <Circle aria-hidden className="size-4 shrink-0 text-muted-foreground" />,
    running: <Spinner aria-hidden className="size-4 shrink-0" />,
    done: <CircleCheck aria-hidden className="size-4 shrink-0" />,
    unsupported: <CircleMinus aria-hidden className="size-4 shrink-0 text-muted-foreground" />,
    failed: <CircleAlert aria-hidden className="size-4 shrink-0 text-warning" />,
  }[outcome.state];
  return (
    <li className="flex items-start gap-2 text-xs">
      <span className="mt-px">{icon}</span>
      <span className="flex flex-col">
        <span className={cn(muted ? "text-muted-foreground" : "text-foreground")}>{label}</span>
        {note && <span className="text-muted-foreground">{note}</span>}
      </span>
    </li>
  );
}
