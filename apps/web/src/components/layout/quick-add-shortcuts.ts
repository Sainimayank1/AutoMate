import { BellPlus, FileUp, Fuel, type LucideIcon, Route, Wrench } from "lucide-react";

import { ReceiptCurrencyIcon } from "@/components/common/currency-icon";
import { offlineEnabled } from "@/lib/env";
import { useConnectivityStore } from "@/stores/connectivity-store";
import { useSessionStore } from "@/stores/session-store";

export type Shortcut = {
  label: string;
  icon: LucideIcon;
  href: string;
  /** Its form saves on the device without a connection (offline.md §7). */
  offline?: boolean;
};

/** The add forms, in the order of application-navigation.md, each for the active vehicle. */
export function shortcuts(vehicleId: string | undefined): Shortcut[] {
  const forVehicle = vehicleId ? `vehicle=${vehicleId}` : "";
  return [
    { label: "Fuel entry", icon: Fuel, href: "/fuel/new", offline: true },
    { label: "Expense", icon: ReceiptCurrencyIcon, href: "/expenses/new", offline: true },
    { label: "Service record", icon: Wrench, href: "/maintenance/records/new", offline: true },
    {
      label: "Trip",
      icon: Route,
      href: `/trips/new${forVehicle && `?${forVehicle}`}`,
      offline: true,
    },
    // Its details save offline; files wait for the connection.
    { label: "Document", icon: FileUp, href: "/documents/new", offline: true },
    {
      label: "Reminder",
      icon: BellPlus,
      href: `/notifications/reminders?new=1${forVehicle && `&${forVehicle}`}`,
    },
  ];
}

export const NEEDS_CONNECTION = "Needs a connection";

/** The shortcuts, each saying whether it can't be used right now: no connection, nothing to queue. */
export function useShortcuts(vehicleId: string | undefined) {
  const online = useConnectivityStore((state) => state.status === "online");
  // Saved offline only for a session kept on this device (offline.md §7).
  const queues = useSessionStore((state) => offlineEnabled() && Boolean(state.session?.persistent));
  return shortcuts(vehicleId).map((shortcut) => ({
    ...shortcut,
    needsConnection: !online && !(shortcut.offline && queues),
  }));
}
