import {
  FUEL_UNIT,
  type FuelStationDetails,
  MIN_MILEAGE_OBSERVATIONS,
  type StationFillUp,
  type StationMileage,
  stationNameSchema,
  type Vehicle,
} from "@automate/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, BadgeCheck, ExternalLink, MoreVertical, Pencil, SearchX } from "lucide-react";
import { lazy, type ReactNode, Suspense, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useParams } from "react-router";

import { FormField } from "@/components/common/form-field";
import { PageContainer } from "@/components/common/page-container";
import { Pager } from "@/components/common/pager";
import { EmptyState } from "@/components/feedback/empty-state";
import { ErrorState } from "@/components/feedback/error-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { FuelFilters } from "@/features/fuel/components/fuel-filters";
import { IdentifyStation } from "@/features/fuel/components/identify-station";
import { StationSpendChart } from "@/features/fuel/components/station-spend-chart";
import {
  useFuelStation,
  useRenameStation,
  useSetFuelStation,
  useStationFillUps,
} from "@/features/fuel/hooks/use-fuel";
import { type FuelFilterState, useFuelFilters } from "@/features/fuel/hooks/use-fuel-filters";
import { FUEL_TYPE_LABELS, vehicleName } from "@/features/garage/constants";
import { useVehicles } from "@/features/garage/hooks/use-vehicles";
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatDistance,
  formatEfficiency,
  formatNumber,
  formatPricePerVolume,
  formatRegistration,
  formatVolume,
  volumeLabel,
} from "@/utils/format";

const StationMap = lazy(() => import("@/features/fuel/components/station-map"));

const carOf = (vehicles: Vehicle[], id: string) => vehicles.find((vehicle) => vehicle.id === id);

/**
 * One of the user's stations: what they bought there, from the saved fill-ups linked to it,
 * filtered like the map (every vehicle by default), and those fill-ups, each correctable.
 * Built from Stitch "Workshop Details" ("Fuel — Station details" still to design).
 */
export function Component() {
  const { stationId = "" } = useParams();
  const filters = useFuelFilters(undefined);
  const station = useFuelStation(stationId, filters.query);
  const vehicles = [...(useVehicles().data ?? []), ...(useVehicles({ archived: true }).data ?? [])];

  if (station.isPending) {
    return (
      <PageContainer>
        <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading station">
          <Skeleton className="h-16 w-80" />
          <Skeleton className="h-40 rounded-xl" />
          <Skeleton className="h-72 rounded-xl" />
        </div>
      </PageContainer>
    );
  }
  if (station.isError) {
    return (
      <PageContainer>
        {station.error.status === 404 || station.error.status === 400 ? (
          <EmptyState
            className="rounded-xl border border-dashed"
            icon={SearchX}
            title="Station not found"
            description="It isn't one of your stations."
            action={
              <Button variant="outline" asChild>
                <Link to="/fuel/stations">Back to stations</Link>
              </Button>
            }
          />
        ) : (
          <ErrorState
            title="Couldn't load this station"
            error={station.error}
            onRetry={() => void station.refetch()}
          />
        )}
      </PageContainer>
    );
  }
  return <StationDetails station={station.data} filters={filters} vehicles={vehicles} />;
}

function StationDetails({
  station,
  filters,
  vehicles,
}: {
  station: FuelStationDetails;
  filters: FuelFilterState;
  vehicles: Vehicle[];
}) {
  const [renaming, setRenaming] = useState(false);
  const { stats } = station;
  const top = stats.vehicles[0];
  const topCar = top && carOf(vehicles, top.vehicleId);
  const amounts = stats.quantities.map((quantity) => formatVolume(quantity.total, quantity.unit));
  return (
    <PageContainer>
      <section className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          <Link
            to="/fuel/stations"
            className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-primary hover:underline"
          >
            <ArrowLeft className="size-4" aria-hidden />
            Stations
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-heading text-2xl font-medium break-words">{station.name}</h1>
            <Badge variant="outline" className="border-transparent bg-primary/15 text-primary">
              <BadgeCheck data-icon="inline-start" aria-hidden />
              Confirmed by you
            </Badge>
            <Badge variant="secondary">
              {station.source === "OSM" ? "From OpenStreetMap" : "Named by you"}
            </Badge>
          </div>
          {station.address && <p className="text-sm text-muted-foreground">{station.address}</p>}
        </div>
        <Button variant="outline" onClick={() => setRenaming(true)}>
          <Pencil data-icon="inline-start" />
          Rename
        </Button>
      </section>

      <FuelFilters filters={filters} vehicles={vehicles} label="Station filters" />

      <section className="flex flex-col gap-2" aria-label="Summary">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
          <Stat label="Visits">{stats.visits}</Stat>
          <Stat
            label="Total spent"
            caption={
              station.share === null
                ? undefined
                : `${formatNumber(station.share)}% of your fuel spend`
            }
          >
            {formatCurrency(stats.totalAmount)}
          </Stat>
          <Stat label="Fuel bought">{amounts.length ? amounts.join(" · ") : "—"}</Stat>
          <Stat
            label="Average fill-up"
            caption={stats.quantities
              .map((quantity) => formatVolume(quantity.average, quantity.unit))
              .join(" · ")}
          >
            {stats.averageAmount ? formatCurrency(stats.averageAmount) : "—"}
          </Stat>
          <Stat
            label="Last visit"
            caption={stats.firstVisit ? `First visit ${formatDate(stats.firstVisit)}` : undefined}
          >
            {stats.lastVisit ? formatDate(stats.lastVisit) : "—"}
          </Stat>
          <Stat
            label="Most used vehicle"
            caption={top ? `${top.visits} of ${stats.visits} visits` : undefined}
          >
            {top ? (topCar ? vehicleName(topCar) : "A vehicle") : "—"}
          </Stat>
        </div>
        <p className="text-sm text-muted-foreground">
          From your saved fill-ups linked to this station.
        </p>
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-12">
        <div className="flex flex-col gap-6 lg:col-span-8">
          <Card>
            <CardHeader>
              <CardTitle>Monthly spending</CardTitle>
              <CardDescription>What you paid here each month</CardDescription>
            </CardHeader>
            <CardContent>
              {station.months.length ? (
                <StationSpendChart months={station.months} />
              ) : (
                <p className="text-sm text-muted-foreground">No visits match these filters.</p>
              )}
            </CardContent>
          </Card>
          <FillUps
            // New filters start from the first page.
            key={JSON.stringify(filters.query)}
            station={station}
            filters={filters}
            vehicles={vehicles}
          />
          <MileageObservations rows={station.mileage} vehicles={vehicles} />
        </div>
        <div className="flex flex-col gap-6 lg:col-span-4">
          <Card>
            <CardHeader>
              <CardTitle>Location</CardTitle>
              <CardDescription>
                {station.source === "OSM"
                  ? "Position from OpenStreetMap."
                  : "Where you logged the fill-up you named it from."}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              <Suspense
                fallback={<Skeleton className="h-56 w-full rounded-lg" aria-label="Loading map" />}
              >
                <StationMap
                  name={station.name}
                  latitude={station.latitude}
                  longitude={station.longitude}
                />
              </Suspense>
              <a
                // A link, not an API: opens the maps app or site with these coordinates; no key, no cost.
                href={`https://www.google.com/maps/search/?api=1&query=${station.latitude},${station.longitude}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex w-fit items-center gap-1 font-medium text-primary hover:underline"
              >
                Open in Google Maps
                <ExternalLink className="size-3.5" aria-hidden />
              </a>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>By vehicle</CardTitle>
            </CardHeader>
            <CardContent>
              {stats.vehicles.length === 0 ? (
                <p className="text-sm text-muted-foreground">No visits match these filters.</p>
              ) : (
                <ul className="flex flex-col divide-y text-sm">
                  {stats.vehicles.map((use) => {
                    const car = carOf(vehicles, use.vehicleId);
                    return (
                      <li
                        key={use.vehicleId}
                        className="flex items-start justify-between gap-3 py-3"
                      >
                        <div className="min-w-0">
                          <p className="font-medium">{car ? vehicleName(car) : "A vehicle"}</p>
                          <p className="text-muted-foreground tabular-nums">
                            {[
                              car?.registrationNumber && formatRegistration(car.registrationNumber),
                              `${use.visits} ${use.visits === 1 ? "visit" : "visits"}`,
                              `last ${formatDate(use.lastVisit)}`,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        </div>
                        <span className="shrink-0 font-medium tabular-nums">
                          {formatCurrency(use.totalAmount)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <RenameDialog station={station} open={renaming} onOpenChange={setRenaming} />
    </PageContainer>
  );
}

function Stat({
  label,
  caption,
  children,
}: {
  label: string;
  caption?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border bg-card p-4">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="font-heading text-xl font-medium break-words tabular-nums">{children}</span>
      {caption && <span className="text-xs text-muted-foreground tabular-nums">{caption}</span>}
    </div>
  );
}

function FillUps({
  station,
  filters,
  vehicles,
}: {
  station: FuelStationDetails;
  filters: FuelFilterState;
  vehicles: Vehicle[];
}) {
  const [page, setPage] = useState(1);
  const fills = useStationFillUps(station.id, { ...filters.query, page });
  const setStation = useSetFuelStation();
  const [identifying, setIdentifying] = useState<StationFillUp | null>(null);
  const items = fills.data?.items;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Fill-ups here</CardTitle>
        <CardDescription>Newest first</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {fills.isError ? (
          <ErrorState
            title="Couldn't load the fill-ups"
            error={fills.error}
            onRetry={() => void fills.refetch()}
          />
        ) : !items ? (
          <Skeleton className="h-32 rounded-lg" aria-label="Loading fill-ups" />
        ) : items.length === 0 ? (
          filters.filtered ? (
            <div className="flex flex-col items-start gap-3 text-sm text-muted-foreground">
              <p>No fill-ups here match these filters.</p>
              <Button
                variant="outline"
                onClick={() => filters.set({ from: null, to: null, fuel: null })}
              >
                Clear filters
              </Button>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              No fill-ups are linked to this station any more.
            </p>
          )
        ) : (
          <ul className="flex flex-col divide-y">
            {items.map((fill) => {
              const car = carOf(vehicles, fill.vehicleId);
              const unit = FUEL_UNIT[fill.fuelType];
              return (
                <li key={fill.id} className="flex items-start justify-between gap-2 py-3">
                  <Link
                    to={`/fuel/${fill.vehicleId}/${fill.id}/edit`}
                    className="min-w-0 flex-1 rounded-sm hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <p className="text-sm font-medium">
                      <span className="text-muted-foreground tabular-nums">
                        {formatDateTime(fill.filledAt)}
                      </span>
                      {car && ` · ${vehicleName(car)}`}
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground tabular-nums">
                      {formatVolume(fill.quantity, unit)} ·{" "}
                      {formatPricePerVolume(fill.pricePerUnit, unit)}/{volumeLabel(unit)} ·{" "}
                      {formatDistance(fill.odometerKm)}
                    </p>
                    {fill.observation && (
                      <p className="mt-1 text-sm text-muted-foreground tabular-nums">
                        Observed mileage after this fill-up:{" "}
                        {formatEfficiency(fill.observation.mileage, unit)} over{" "}
                        {formatDistance(fill.observation.distanceKm)}
                      </p>
                    )}
                  </Link>
                  <span className="shrink-0 pt-0.5 text-sm font-medium tabular-nums">
                    {formatCurrency(fill.totalAmount)}
                  </span>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Actions for the fill-up on ${formatDate(fill.filledAt)}`}
                      >
                        <MoreVertical />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem asChild>
                        <Link to={`/fuel/${fill.vehicleId}/${fill.id}/edit`}>Edit fill-up</Link>
                      </DropdownMenuItem>
                      {fill.located && (
                        <DropdownMenuItem onSelect={() => setIdentifying(fill)}>
                          Change station
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem
                        disabled={setStation.isPending}
                        onSelect={() => setStation.mutate({ fill, link: null })}
                      >
                        Remove from this station
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              );
            })}
          </ul>
        )}
        {fills.data && fills.data.meta.totalPages > 1 && (
          <Pager page={page} pageCount={fills.data.meta.totalPages} onPageChange={setPage} />
        )}
      </CardContent>
      {identifying && (
        <IdentifyStation
          fill={identifying}
          open
          onOpenChange={(open) => !open && setIdentifying(null)}
        />
      )}
    </Card>
  );
}

/**
 * The mileage observed after full tanks filled here, per vehicle and fuel, beside the vehicle's
 * own: a sample size always, a figure only from `MIN_MILEAGE_OBSERVATIONS`, never a verdict on
 * the fuel.
 */
function MileageObservations({ rows, vehicles }: { rows: StationMileage[]; vehicles: Vehicle[] }) {
  const fuels = (vehicleId: string) => rows.filter((row) => row.vehicleId === vehicleId).length;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Mileage observations</CardTitle>
        <CardDescription>Observed mileage after full tanks filled at this station</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        {rows.length === 0 ? (
          <p className="text-muted-foreground">No full tanks filled here match these filters.</p>
        ) : (
          <ul className="flex flex-col divide-y">
            {rows.map((row) => {
              const car = carOf(vehicles, row.vehicleId);
              const unit = FUEL_UNIT[row.fuelType];
              return (
                <li
                  key={`${row.vehicleId}-${row.fuelType}`}
                  className="flex items-start justify-between gap-3 py-3"
                >
                  <div className="min-w-0">
                    <p className="font-medium">
                      {car ? vehicleName(car) : "A vehicle"}
                      {fuels(row.vehicleId) > 1 && ` · ${FUEL_TYPE_LABELS[row.fuelType]}`}
                    </p>
                    <p className="text-muted-foreground tabular-nums">
                      {row.observations} {row.observations === 1 ? "observation" : "observations"}{" "}
                      from {row.fullTanks} full {row.fullTanks === 1 ? "tank" : "tanks"} here
                    </p>
                    {row.overall && (
                      <p className="text-muted-foreground tabular-nums">
                        All its full tanks: {formatEfficiency(row.overall.mileage, unit)} (
                        {row.overall.observations})
                      </p>
                    )}
                  </div>
                  {row.mileage ? (
                    <span className="shrink-0 font-heading text-lg font-medium tabular-nums">
                      {formatEfficiency(row.mileage, unit)}
                    </span>
                  ) : (
                    <span className="shrink-0 text-right text-muted-foreground">
                      Not enough yet
                      <br />
                      <span className="tabular-nums">
                        {row.observations} of {MIN_MILEAGE_OBSERVATIONS} needed
                      </span>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">
          A full tank counts when it, and any top-ups before the next full tank, were bought here:
          the distance to that next full tank divided by the fuel added. Driving, traffic, AC, roads
          and the vehicle&apos;s condition all change mileage, so this doesn&apos;t measure fuel
          quality.
        </p>
      </CardContent>
    </Card>
  );
}

/** The name on the station, its fill-ups and their expenses. */
function RenameDialog({
  station,
  open,
  onOpenChange,
}: {
  station: FuelStationDetails;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const rename = useRenameStation(station.id);
  const form = useForm({
    resolver: zodResolver(stationNameSchema),
    values: { name: station.name },
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rename station</DialogTitle>
          <DialogDescription>
            Its fill-ups and their expenses take the new name, on every vehicle.
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          onSubmit={form.handleSubmit(({ name }) =>
            rename.mutate(name, { onSuccess: () => onOpenChange(false) }),
          )}
          className="flex flex-col gap-4"
        >
          <FormField
            control={form.control}
            name="name"
            label="Name"
            render={(field) => <Input {...field} autoComplete="off" />}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={rename.isPending}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
