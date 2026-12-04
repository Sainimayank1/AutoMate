import type { DiagnosticCodeHistory, DiagnosticRepair, DtcUrgency } from "@automate/shared";
import { Eye, TriangleAlert, Wrench } from "lucide-react";

import type { StatusTone } from "@/components/common/status-badge";
import { formatDate, formatNumber } from "@/utils/format";

import type { ObdErrorCode } from "./obd/errors";
import type { TransportKind } from "./obd/transport";
import type { ObdConnection } from "./stores/obd-store";

export const TRANSPORT_LABELS: Record<TransportKind, string> = {
  BLE: "Bluetooth LE adapter",
  SERIAL: "Classic Bluetooth or USB adapter",
  SIMULATED: "Simulated adapter",
};

/** How a code's `dtcUrgency` level looks. */
export const URGENCY_BADGE = {
  PROMPT: { tone: "warning", icon: TriangleAlert },
  SOON: { tone: "neutral", icon: Wrench },
  WATCH: { tone: "neutral", icon: Eye },
} as const satisfies Record<DtcUrgency["level"], { tone: StatusTone; icon: unknown }>;

export const STEP_TEXT: Record<Extract<ObdConnection, { state: "connecting" }>["step"], string> = {
  linking: "Choose your adapter in the browser's list…",
  initialising: "Setting up the adapter…",
  searching: "Looking for your car's OBD protocol. This can take up to 20 seconds.",
};

/** What went wrong and what to do, for every connection failure. */
export const ERROR_COPY: Record<ObdErrorCode, { title: string; description: string }> = {
  UNSUPPORTED: {
    title: "This browser can't reach the adapter",
    description: "Use Chrome or Edge on Android, Windows or macOS.",
  },
  CANCELLED: {
    title: "No adapter chosen",
    description:
      "If yours wasn't in the list: plug it in, turn the ignition on and check Bluetooth is on. Pair a Classic Bluetooth adapter in your phone's Bluetooth settings first.",
  },
  PERMISSION_DENIED: {
    title: "Access was blocked",
    description:
      "Allow Bluetooth (or serial port) access for this site in the browser's site settings, then try again.",
  },
  NOT_AN_ADAPTER: {
    title: "That device isn't a supported adapter",
    description:
      "AutoMate knows the common ELM327-style Bluetooth LE adapters. For a Classic Bluetooth adapter, pair it and choose “Classic Bluetooth or USB adapter”.",
  },
  CONNECTION_FAILED: {
    title: "Couldn't connect to the adapter",
    description: "Move closer, close other OBD apps that may be using it, and try again.",
  },
  CONNECTION_LOST: {
    title: "Connection lost",
    description:
      "The adapter stopped responding. Check the ignition and adapter seating, then reconnect.",
  },
  TIMEOUT: {
    title: "The adapter stopped answering",
    description: "Unplug it for a few seconds, plug it back in and reconnect.",
  },
  ADAPTER_ERROR: {
    title: "The adapter didn't respond as expected",
    description:
      "It may not be ELM327-compatible, or it's a clone missing standard commands. Reconnect; if it keeps failing, another adapter may be needed.",
  },
  NO_VEHICLE: {
    title: "The car didn't answer",
    description:
      "Turn the ignition on (the engine can stay off) and try again. Some cars, electric ones especially, don't support generic OBD-II.",
  },
  COMMAND_BLOCKED: {
    title: "A command was blocked",
    description: "AutoMate only sends read-only diagnostic commands.",
  },
};

/** Maintenance's "Log service", opened as a repair linked to the code (saved only by the user). */
export const logRepairPath = (code: string) => `/maintenance/records/new?faultCode=${code}`;

export const recordPath = (vehicleId: string, repair: DiagnosticRepair) =>
  `/maintenance/records/${vehicleId}/${repair.recordId}`;

/** What the scans since a code's latest repair said: never that it's fixed. */
export function repairText({
  serviceDate,
  scansSince,
  reportedSince,
}: NonNullable<DiagnosticCodeHistory["repair"]>) {
  const logged = `Repair logged ${formatDate(serviceDate)}`;
  if (reportedSince) return `${logged}, reported again since`;
  if (scansSince === 0) return `${logged}, scan again to check`;
  return `${logged}, not reported in ${scansSince === 1 ? "1 scan" : `${formatNumber(scansSince)} scans`} since`;
}
