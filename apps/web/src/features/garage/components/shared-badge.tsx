import { type Vehicle, VEHICLE_ROLE_LABELS } from "@automate/shared";
import { Users } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { isOwn, roleOn } from "@/hooks/use-can";

/** Stitch "Vehicle Members" / "Incoming Invitation": "Arjun Mehta's · Driver" on a vehicle shared with you, "Shared with 2" on your own; else nothing. */
export function SharedBadge({ vehicle, className }: { vehicle: Vehicle; className?: string }) {
  const { access } = vehicle;
  if (!access || (isOwn(vehicle) && !access.memberCount)) return null;
  return (
    <Badge variant="outline" className={className}>
      <Users aria-hidden />
      {isOwn(vehicle)
        ? `Shared with ${access.memberCount}`
        : `${access.ownerName ? `${access.ownerName}'s` : "Shared"} · ${VEHICLE_ROLE_LABELS[roleOn(vehicle)]}`}
    </Badge>
  );
}
