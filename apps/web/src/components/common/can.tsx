import type { Authored, VehiclePermission } from "@automate/shared";
import type { ReactNode } from "react";

import { useCan } from "@/hooks/use-can";

/** Shows a control only when your role on the vehicle allows it (see `useCan`). */
export function Can({
  to,
  on,
  record,
  children,
}: {
  to: VehiclePermission;
  /** The vehicle's id; the active vehicle when left out. */
  on?: string | null;
  record?: Authored;
  children: ReactNode;
}) {
  return useCan()(to, on, record) ? children : null;
}
