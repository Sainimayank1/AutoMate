import { STATION_SORTS, type StationSort } from "@automate/shared";
import { Car, MapPin } from "lucide-react";
import { lazy, type ReactNode, Suspense, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { PageContainer } from "@/components/common/page-container";
import { Pager } from "@/components/common/pager";
import { StatCard } from "@/components/common/stat-card";
import { EmptyState } from "@/components/feedback/empty-state";
import { ErrorState } from "@/components/feedback/error-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { FuelFilters } from "@/features/fuel/components/fuel-filters";
import { AddFuelButton, FuelHeader } from "@/features/fuel/components/fuel-header";
import {
  useFuelLocations,
  useStationRanking,
  useStationsSummary,
} from "@/features/fuel/hooks/use-fuel";
import { type FuelFilterState, useFuelFilters } from "@/features/fuel/hooks/use-fuel-filters";
import { useVehicles } from "@/features/garage/hooks/use-vehicles";
import { useActiveVehicle } from "@/hooks/use-active-vehicle";
import { formatCurrency, formatDate, formatNumber, formatVolume } from "@/utils/format";

const FuelMap = lazy(() => import("@/features/fuel/components/fuel-map"));

const MAP_HEIGHT = "h-[420px] md:h-[520px]";

const SORT_LABELS: Record<StationSort, string> = {
  visits: "Most visited",
  spend: "Highest spend",
  quantity: "Most fuel bought",
  recent: "Recently visited",
};

const plural = (count: number, one: string, many = `${one}s`) =>
  `${formatNumber(count)} ${count === 1 ? one : many}`;

/**
 * Stitch "Fuel — Stations — Desktop / Mobile": where the fill-ups happened, on a map, filtered by
 * vehicle, dates and fuel on the server. Only fill-ups with a recorded location appear; the rest
 * stay in the history. Above the map, your stations together and how many fill-ups have one;
 * below, your stations ranked (both still to design in Stitch). Deviation: the header keeps the
 * Fuel page's own title and action ("Fuel & mileage", "Add fuel").
 */
export function Component() {
  const garage = useActiveVehicle();
  const vehicles = [...(useVehicles().data ?? []), ...(useVehicles({ archived: true }).data ?? [])];
  const filters = useFuelFilters(garage.activeVehicle?.id);
  // Identifying past fill-ups: the map shows only those without a station.
  const unidentified = useSearchParams()[0].get("station") === "none";
  const points = useFuelLocations(
    { ...filters.query, ...(unidentified && { unidentified }) },
    !garage.isPending,
  );
  const summary = useStationsSummary(filters.query, !garage.isPending);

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

      {summary.isError ? (
        <ErrorState
          title="Couldn't load your station figures"
          error={summary.error}
          onRetry={() => void summary.refetch()}
        />
      ) : summary.data?.fillUps.total === 0 ? null : (
        <section aria-label="Station summary" className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard
              label="Stations"
              loading={!summary.data}
              value={formatNumber(summary.data?.stations)}
              hint="With a visit"
            />
            <StatCard
              label="Visits"
              loading={!summary.data}
              value={formatNumber(summary.data?.visits)}
              hint="Fill-ups linked to a station"
            />
            <StatCard
              label="Spent at stations"
              loading={!summary.data}
              value={formatCurrency(summary.data?.totalAmount)}
              hint={
                summary.data?.share != null &&
                `${formatNumber(summary.data.share)}% of your fuel spend`
              }
            />
            <StatCard
              label="Fuel bought"
              loading={!summary.data}
              value={
                summary.data?.quantities.length
                  ? summary.data.quantities
                      .map((quantity) => formatVolume(quantity.total, quantity.unit))
                      .join(" · ")
                  : "—"
              }
            />
          </div>
          {summary.data && (
            <p className="text-sm text-muted-foreground">
              {/* Data quality: how much of the fuel history the station figures see. */}
              {formatNumber(summary.data.visits)} of {plural(summary.data.fillUps.total, "fill-up")}{" "}
              {summary.data.visits === 1 ? "is" : "are"} linked to a station.
              {summary.data.fillUps.locatedUnlinked > 0 && (
                <>
                  {" "}
                  {plural(summary.data.fillUps.locatedUnlinked, "more has", "more have")} a
                  location:{" "}
                  <Button
                    variant="link"
                    className="h-auto p-0 text-sm"
                    onClick={() => filters.set({ station: "none" })}
                  >
                    {summary.data.fillUps.locatedUnlinked === 1
                      ? "identify its station"
                      : "identify their stations"}
                  </Button>
                  .
                </>
              )}
              {summary.data.fillUps.unlocated > 0 &&
                ` ${plural(summary.data.fillUps.unlocated, "has", "have")} no location and ${summary.data.fillUps.unlocated === 1 ? "stays" : "stay"} out of the station figures.`}
            </p>
          )}
        </section>
      )}

      {unidentified && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-sm">
          <p>
            Showing fill-ups without a station. Select one and choose &ldquo;Identify
            station&rdquo;; your stations nearby come first.
          </p>
          <Button variant="outline" size="sm" onClick={() => filters.set({ station: null })}>
            Show all
          </Button>
        </div>
      )}

      {points.isError ? (
        <ErrorState
          title="Couldn't load the map"
          error={points.error}
          onRetry={() => void points.refetch()}
        />
      ) : !points.data ? (
        <Skeleton className={`${MAP_HEIGHT} rounded-xl`} aria-label="Loading map" />
      ) : points.data.length === 0 ? (
        unidentified ? (
          <EmptyState
            className="rounded-xl border border-dashed"
            icon={MapPin}
            title="Every fill-up with a location has a station"
            action={
              <Button variant="outline" onClick={() => filters.set({ station: null })}>
                Show all
              </Button>
            }
          />
        ) : filters.filtered ? (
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

      {!!summary.data?.stations && (
        <StationRanking
          // New filters start from the first page.
          key={JSON.stringify(filters.query)}
          filters={filters}
        />
      )}
    </>,
  );
}

/** Your stations ranked by visits, spend, fuel or the latest visit, with each one's share. */
function StationRanking({ filters }: { filters: FuelFilterState }) {
  const [sort, setSort] = useState<StationSort>("visits");
  const [page, setPage] = useState(1);
  const ranking = useStationRanking({ ...filters.query, sort, page });
  const items = ranking.data?.items;
  const offset = ranking.data ? (ranking.data.meta.page - 1) * ranking.data.meta.pageSize : 0;
  return (
    <Card>
      <CardHeader className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <CardTitle>Your stations</CardTitle>
          <CardDescription>From your fill-ups linked to a station</CardDescription>
        </div>
        <Select
          value={sort}
          onValueChange={(value) => {
            setSort(value as StationSort);
            setPage(1);
          }}
        >
          <SelectTrigger className="w-48" aria-label="Rank stations by">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATION_SORTS.map((key) => (
              <SelectItem key={key} value={key}>
                {SORT_LABELS[key]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {ranking.isError ? (
          <ErrorState
            title="Couldn't load your stations"
            error={ranking.error}
            onRetry={() => void ranking.refetch()}
          />
        ) : !items ? (
          <Skeleton className="h-40 rounded-lg" aria-label="Loading stations" />
        ) : (
          <ol className="flex flex-col divide-y">
            {items.map((station, index) => (
              <li key={station.id} className="flex items-start gap-3 py-3">
                <span className="w-6 shrink-0 pt-0.5 text-sm text-muted-foreground tabular-nums">
                  {offset + index + 1}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <Link
                      to={`/fuel/stations/${station.id}`}
                      className="min-w-0 truncate text-sm font-medium hover:underline"
                    >
                      {station.name}
                    </Link>
                    <span className="shrink-0 text-sm font-medium tabular-nums">
                      {formatCurrency(station.stats.totalAmount)}
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground tabular-nums">
                    {[
                      plural(station.stats.visits, "visit"),
                      ...station.stats.quantities.map((quantity) =>
                        formatVolume(quantity.total, quantity.unit),
                      ),
                      station.stats.lastVisit && `last ${formatDate(station.stats.lastVisit)}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {station.share !== null && (
                    <div className="flex items-center gap-3">
                      <Progress
                        value={station.share}
                        aria-label={`${station.name}: ${formatNumber(station.share)}% of your fuel spend`}
                        className="h-1.5"
                      />
                      <span className="w-12 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                        {formatNumber(station.share)}%
                      </span>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
        {ranking.data && ranking.data.meta.totalPages > 1 && (
          <Pager page={page} pageCount={ranking.data.meta.totalPages} onPageChange={setPage} />
        )}
      </CardContent>
    </Card>
  );
}
