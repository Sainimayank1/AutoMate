import { canOnVehicle, type Vehicle, type VehiclePermission } from "@automate/shared";

import { useVehicles } from "@/features/garage/hooks/use-vehicles";
import { useActiveVehicleStore } from "@/stores/vehicle-store";

/**
 * The vehicle every module works on. The choice is remembered per device; if it no longer exists
 * (deleted, archived, another account) the first vehicle in the garage stands in. With a
 * permission: only the vehicles your role allows it on (a form that adds a record).
 */
export function useActiveVehicle(permission?: VehiclePermission) {
  const query = useVehicles();
  const activeVehicleId = useActiveVehicleStore((state) => state.activeVehicleId);
  const setActiveVehicleId = useActiveVehicleStore((state) => state.setActiveVehicleId);

  const all = query.data ?? [];
  const vehicles = permission
    ? all.filter((vehicle) => canOnVehicle(vehicle.access?.role ?? "OWNER", permission))
    : all;
  const activeVehicle: Vehicle | null =
    vehicles.find((vehicle) => vehicle.id === activeVehicleId) ?? vehicles[0] ?? null;

  return { ...query, vehicles, activeVehicle, setActiveVehicleId };
}
