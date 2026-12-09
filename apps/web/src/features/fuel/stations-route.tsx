import { FUELS_FOR_VEHICLE, FuelType } from "@automate/shared";
import { format, parseISO } from "date-fns";
import { Car, MapPin } from "lucide-react";
import { lazy, type ReactNode, Suspense } from "react";
import { Link, useSearchParams } from "react-router";

import { DatePicker } from "@/components/common/date-picker";
import { PageContainer } from "@/components/common/page-container";
import { EmptyState } from "@/components/feedback/empty-state";
import { ErrorState } from "@/components/feedback/error-state";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { AddFuelButton, FuelHeader } from "@/features/fuel/components/fuel-header";
import { useFuelLocations } from "@/features/fuel/hooks/use-fuel";
import type { FuelLocationParams } from "@/features/fuel/services/fuel-service";
import { FUEL_TYPE_LABELS, vehicleName } from "@/features/garage/constants";
import { useVehicles } from "@/features/garage/hooks/use-vehicles";
import { useActiveVehicle } from "@/hooks/use-active-vehicle";
import { datePattern } from "@/utils/format";

const FuelMap = lazy(() => import("@/features/fuel/components/fuel-map"));

const ALL = "all";
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAP_HEIGHT = "h-[420px] md:h-[520px]";

/** The map's filters, in the URL: the vehicle (the active one by default, or all), dates, fuel. */
function useMapFilters(activeVehicleId: string | undefined) {
  const [params, setParams] = useSearchParams();
  const get = (key: string) => params.get(key)?.trim() || undefined;
  const day = (key: string) => {
    const value = get(key);
    return value && DAY.test(value) ? value : undefined;
  };
  const vehicle = get("vehicle") ?? activeVehicleId ?? ALL;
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
    /** Dates or fuel narrow the map; the vehicle is a scope, kept by "Clear filters". */
    filtered: !!(query.from || query.to || query.fuelType),
  };
}

/**
 * Stitch "Fuel — Stations — Desktop / Mobile": where the fill-ups happened, on a map, filtered by
 * vehicle, dates and fuel on the server. Only fill-ups with a recorded location appear; the rest
 * stay in the history. Station identification and statistics come in later phases. Deviation: the
 * header keeps the Fuel page's own title and action ("Fuel & mileage", "Add fuel").
 */
export function Component() {
  const garage = useActiveVehicle();
  const vehicles = [...(useVehicles().data ?? []), ...(useVehicles({ archived: true }).data ?? [])];
  const filters = useMapFilters(garage.activeVehicle?.id);
  const points = useFuelLocations(filters.query, !garage.isPending);

  const page = (actions: ReactNode, body: ReactNode) => (
    <PageContainer>
      <FuelHeader tab="stations" description="Where you filled up" actions={actions} />
      {body}
    </PageContainer>
  );

  if (garage.isError && !garage.data) {
    return page(
      null,
      <ErrorState
        title="Couldn't load your garage"
        error={garage.error}
        onRetry={() => void garage.refetch()}
      />,
    );
  }
  if (!garage.isPending && !garage.activeVehicle) {
    return page(
      null,
      <EmptyState
        className="rounded-xl border border-dashed"
        icon={Car}
        title="Add a vehicle first"
        description="Fill-ups are logged against a vehicle in your garage."
        action={
          <Button asChild>
            <Link to="/garage/new">Add vehicle</Link>
          </Button>
        }
      />,
    );
  }

  const inScope = filters.query.vehicleId
    ? vehicles.filter((vehicle) => vehicle.id === filters.query.vehicleId)
    : vehicles;
  const fuels = Object.values(FuelType).filter((fuel) =>
    inScope.some((vehicle) => FUELS_FOR_VEHICLE[vehicle.fuelType].includes(fuel)),
  );
  const { from, to } = filters.query;

  return page(
    <AddFuelButton />,
    <>
      <section aria-label="Map filters" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="fuel-map-vehicle">Vehicle</Label>
          <Select
            value={filters.vehicle}
            onValueChange={(value) => filters.set({ vehicle: value })}
          >
            <SelectTrigger id="fuel-map-vehicle" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {vehicles.map((vehicle) => (
                <SelectItem key={vehicle.id} value={vehicle.id}>
                  {vehicleName(vehicle)}
                </SelectItem>
              ))}
              <SelectItem value={ALL}>All vehicles</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {/* Below lg: vehicle and fuel on the first row, the dates on the second (Stitch mobile). */}
        <div className="flex flex-col gap-1.5 max-lg:order-last">
          <Label htmlFor="fuel-map-from">From</Label>
          <DatePicker
            id="fuel-map-from"
            value={from ? parseISO(from) : undefined}
            onChange={(date) => filters.set({ from: date ? format(date, "yyyy-MM-dd") : null })}
            disabledDates={{ after: to ? parseISO(to) : new Date() }}
            placeholder={datePattern()}
          />
        </div>
        <div className="flex flex-col gap-1.5 max-lg:order-last">
          <Label htmlFor="fuel-map-to">To</Label>
          <DatePicker
            id="fuel-map-to"
            value={to ? parseISO(to) : undefined}
            onChange={(date) => filters.set({ to: date ? format(date, "yyyy-MM-dd") : null })}
            disabledDates={[{ after: new Date() }, ...(from ? [{ before: parseISO(from) }] : [])]}
            placeholder={datePattern()}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="fuel-map-fuel">Fuel type</Label>
          <Select
            value={filters.query.fuelType ?? ALL}
            onValueChange={(value) => filters.set({ fuel: value === ALL ? null : value })}
          >
            <SelectTrigger id="fuel-map-fuel" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All fuels</SelectItem>
              {fuels.map((fuel) => (
                <SelectItem key={fuel} value={fuel}>
                  {FUEL_TYPE_LABELS[fuel]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </section>

      {points.isError ? (
        <ErrorState
          title="Couldn't load the map"
          error={points.error}
          onRetry={() => void points.refetch()}
        />
      ) : !points.data ? (
        <Skeleton className={`${MAP_HEIGHT} rounded-xl`} aria-label="Loading map" />
      ) : points.data.length === 0 ? (
        filters.filtered ? (
          <EmptyState
            className="rounded-xl border border-dashed"
            icon={MapPin}
            title="No fill-ups with a location match these filters"
            action={
              <Button
                variant="outline"
                onClick={() => filters.set({ from: null, to: null, fuel: null })}
              >
                Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            className="rounded-xl border border-dashed"
            icon={MapPin}
            title="No fill-up locations yet"
            description="Allow location when you add a fill-up and it appears here."
            action={<AddFuelButton />}
          />
        )
      ) : (
        <section aria-label="Fill-up map" className="flex flex-col gap-2">
          <Suspense
            fallback={<Skeleton className={`${MAP_HEIGHT} rounded-xl`} aria-label="Loading map" />}
          >
            <FuelMap points={points.data} vehicles={vehicles} />
          </Suspense>
          <p className="text-sm text-muted-foreground">
            Only fill-ups with a recorded location appear on the map. The rest stay in your history.
          </p>
        </section>
      )}
    </>,
  );
}
