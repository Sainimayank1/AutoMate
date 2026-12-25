import type { VehiclePermission } from "@automate/shared";
import { BellPlus, FileUp, Fuel, type LucideIcon, Route, Wrench } from "lucide-react";

import { ReceiptCurrencyIcon } from "@/components/common/currency-icon";
import { useCan } from "@/hooks/use-can";
import { offlineEnabled } from "@/lib/env";
import { useConnectivityStore } from "@/stores/connectivity-store";
import { useSessionStore } from "@/stores/session-store";

export type Shortcut = {
  label: string;
  icon: LucideIcon;
  href: string;
  /** Its form saves on the device without a connection (offline.md §7). */
  offline?: boolean;
  /** What your role on the vehicle must allow; reminders are your own. */
  needs?: VehiclePermission;
};

/** The add forms, in the order of application-navigation.md, each for the active vehicle. */
export function shortcuts(vehicleId: string | undefined): Shortcut[] {
  const forVehicle = vehicleId ? `vehicle=${vehicleId}` : "";
  return [
    {
      label: "Fuel entry",
      icon: Fuel,
      href: "/fuel/new",
      needs: "fuel.create",
      offline: true,
    },
    {
      label: "Expense",
      icon: ReceiptCurrencyIcon,
      href: "/expenses/new",
      needs: "expense.create",
      offline: true,
    },
    {
      label: "Service record",
      icon: Wrench,
      href: "/maintenance/records/new",
      needs: "maintenance.create",
      offline: true,
    },
    {
      label: "Trip",
      icon: Route,
      href: `/trips/new${forVehicle && `?${forVehicle}`}`,
      needs: "trips.create",
      offline: true,
    },
    {
      label: "Document",
      icon: FileUp,
      href: "/documents/new",
      needs: "documents.manage",
      offline: true,
    },
    {
      label: "Reminder",
      icon: BellPlus,
      href: `/notifications/reminders?new=1${forVehicle && `&${forVehicle}`}`,
      offline: true,
    },
  ];
}

export const NEEDS_CONNECTION = "Needs a connection";

/** The shortcuts, your role on the vehicle allows, each saying whether it can't be used right now (offline). */
export function useShortcuts(vehicleId: string | undefined) {
  const online = useConnectivityStore((state) => state.status === "online");
  // Saved offline only for a session kept on this device (offline.md §7).
  const queues = useSessionStore((state) => offlineEnabled() && Boolean(state.session?.persistent));
  const can = useCan();
  return shortcuts(vehicleId)
    .filter(({ needs }) => !needs || can(needs, vehicleId))
    .map((shortcut) => ({
      ...shortcut,
      needsConnection: !online && !(shortcut.offline && queues),
    }));
}
