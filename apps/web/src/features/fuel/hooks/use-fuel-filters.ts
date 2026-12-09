import { FuelType } from "@automate/shared";
import { useSearchParams } from "react-router";

import type { FuelLocationParams } from "@/features/fuel/services/fuel-service";

export const ALL = "all";
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Fuel filters in the URL: the vehicle (`defaultVehicle`, the active one on the map, else all),
 * dates and fuel. The API applies them; the map and a station's page share them.
 */
export function useFuelFilters(defaultVehicle: string | undefined) {
  const [params, setParams] = useSearchParams();
  const get = (key: string) => params.get(key)?.trim() || undefined;
  const day = (key: string) => {
    const value = get(key);
    return value && DAY.test(value) ? value : undefined;
  };
  const vehicle = get("vehicle") ?? defaultVehicle ?? ALL;
  const query: FuelLocationParams = {
    vehicleId: vehicle === ALL ? undefined : vehicle,
    from: day("from"),
    to: day("to"),
    fuelType: Object.values(FuelType).find((value) => value === get("fuel")),
  };
  const set = (changes: Record<string, string | null>) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true },
    );
  return {
    vehicle,
    query,
    set,
    /** Dates or fuel narrow the results; the vehicle is a scope, kept by "Clear filters". */
    filtered: !!(query.from || query.to || query.fuelType),
  };
}

export type FuelFilterState = ReturnType<typeof useFuelFilters>;
