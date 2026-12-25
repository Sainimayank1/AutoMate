import {
  type Authored,
  canOnVehicle,
  type Vehicle,
  type VehiclePermission,
  VehicleRole,
} from "@automate/shared";

import { useActiveVehicle } from "@/hooks/use-active-vehicle";
import { useSessionStore } from "@/stores/session-store";

/** Your role on a vehicle. Copies kept offline before sharing have none: they were all your own. */
export const roleOn = (vehicle: Pick<Vehicle, "access"> | null | undefined) =>
  vehicle?.access?.role ?? VehicleRole.OWNER;
export const isOwn = (vehicle: Pick<Vehicle, "access">) => roleOn(vehicle) === VehicleRole.OWNER;

/**
 * Whether your role allows something on a vehicle (the active one unless named), so a control that
 * would be refused isn't shown. `record`: the one it's about; drivers change only their own. The
 * API decides; a vehicle that isn't loaded yet counts as yours.
 */
export function useCan() {
  const { vehicles, activeVehicle } = useActiveVehicle();
  const userId = useSessionStore((state) => state.session?.user.id);
  return (permission: VehiclePermission, vehicleId?: string | null, record?: Authored) => {
    const vehicle = vehicleId ? vehicles.find((item) => item.id === vehicleId) : activeVehicle;
    return canOnVehicle(
      roleOn(vehicle),
      permission,
      !!record?.createdById && record.createdById === userId,
    );
  };
}

/**
 * The vehicle's id when it's someone else's: its categories, trip types and workshops are then its
 * owner's, asked for with this id. Undefined on your own vehicles, whose lists are yours.
 */
export function useSharedVehicleId(vehicleId: string | null | undefined) {
  const { vehicles } = useActiveVehicle();
  const vehicle = vehicles.find((item) => item.id === vehicleId);
  return vehicle && !isOwn(vehicle) ? vehicle.id : undefined;
}
