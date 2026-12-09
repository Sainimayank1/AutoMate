import { Car, MapPin } from "lucide-react";
import { lazy, type ReactNode, Suspense } from "react";
import { Link } from "react-router";

import { PageContainer } from "@/components/common/page-container";
import { EmptyState } from "@/components/feedback/empty-state";
import { ErrorState } from "@/components/feedback/error-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { FuelFilters } from "@/features/fuel/components/fuel-filters";
import { AddFuelButton, FuelHeader } from "@/features/fuel/components/fuel-header";
import { useFuelLocations } from "@/features/fuel/hooks/use-fuel";
import { useFuelFilters } from "@/features/fuel/hooks/use-fuel-filters";
import { useVehicles } from "@/features/garage/hooks/use-vehicles";
import { useActiveVehicle } from "@/hooks/use-active-vehicle";

const FuelMap = lazy(() => import("@/features/fuel/components/fuel-map"));

const MAP_HEIGHT = "h-[420px] md:h-[520px]";

/**
 * Stitch "Fuel — Stations — Desktop / Mobile": where the fill-ups happened, on a map, filtered by
 * vehicle, dates and fuel on the server. Only fill-ups with a recorded location appear; the rest
 * stay in the history. Station identification and statistics come in later phases. Deviation: the
 * header keeps the Fuel page's own title and action ("Fuel & mileage", "Add fuel").
 */
export function Component() {
  const garage = useActiveVehicle();
  const vehicles = [...(useVehicles().data ?? []), ...(useVehicles({ archived: true }).data ?? [])];
  const filters = useFuelFilters(garage.activeVehicle?.id);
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

  return page(
    <AddFuelButton />,
    <>
      <FuelFilters filters={filters} vehicles={vehicles} label="Map filters" />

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
