import { useSearchParams } from "react-router";

import { vehicleName } from "@/features/garage/constants";
import { useActiveVehicle } from "@/hooks/use-active-vehicle";

/**
 * The vehicle a new-record form opens for: `?vehicle=<id>` when it's one of the user's vehicles in
 * use, otherwise the active one (which this never changes). `note` explains a link whose vehicle
 * couldn't be used (deleted, archived or not the user's). The API checks ownership again on save.
 */
export function useRequestedVehicle() {
  const garage = useActiveVehicle();
  const [params] = useSearchParams();
  const requested = params.get("vehicle");
  const match = garage.vehicles.find((item) => item.id === requested);
  const vehicle = match ?? garage.activeVehicle;
  const note =
    requested && !match && vehicle
      ? `The vehicle in this link isn't available, so this is for ${vehicleName(vehicle)}.`
      : null;
  return { ...garage, vehicle, note };
}
