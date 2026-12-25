import type { Authored } from "@automate/shared";
import { cn } from "cn";

import { useContributors } from "@/features/garage/hooks/use-sharing";
import { useActiveVehicle } from "@/hooks/use-active-vehicle";
import { useSessionStore } from "@/stores/session-store";

/**
 * "Added by Priya Nair · Edited by you", on records of a shared vehicle and on ones someone else
 * made (kept through a transfer). Nothing on a vehicle only you ever recorded on.
 */
export function AddedBy({
  record,
  vehicleId,
  className,
}: {
  record: Authored;
  vehicleId: string;
  className?: string;
}) {
  const { vehicles } = useActiveVehicle();
  const me = useSessionStore((state) => state.session?.user.id);
  const access = vehicles.find((vehicle) => vehicle.id === vehicleId)?.access;
  const shared = !!access && (access.role !== "OWNER" || access.memberCount > 0);
  const { createdById, updatedById } = record;
  const byOthers = [createdById, updatedById].some((id) => id && id !== me);
  const shown = !!createdById && (shared || byOthers);
  const names = useContributors(vehicleId, shown);
  if (!shown) return null;
  const nameOf = (id: string) => (id === me ? "you" : (names.get(id) ?? "a former member"));
  return (
    <p className={cn("text-xs text-muted-foreground", className)}>
      Added by {nameOf(createdById)}
      {updatedById && ` · Edited by ${nameOf(updatedById)}`}
    </p>
  );
}
