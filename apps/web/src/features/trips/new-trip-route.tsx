import { Car } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";

import { LinkNotice } from "@/components/common/link-notice";
import { EmptyState } from "@/components/feedback/empty-state";
import { LoadingState } from "@/components/feedback/loading-state";
import { Button } from "@/components/ui/button";
import { TripForm } from "@/features/trips/components/trip-form";
import { duplicateTripForm, newTripForm } from "@/features/trips/components/trip-form-model";
import { useCreateTrip, useTrip } from "@/features/trips/hooks/use-trips";
import { useRequestedVehicle } from "@/hooks/use-requested-vehicle";
import { accountToday } from "@/utils/account-time";

/** `/trips/new[?vehicle=<id> | ?duplicate=<tripId>]`: log a trip (a copy keeps route and type). */
export function Component() {
  const {
    vehicles: list,
    vehicle: requested,
    note,
    isPending,
  } = useRequestedVehicle("trips.create");
  const [params] = useSearchParams();
  const duplicateId = params.get("duplicate") ?? "";
  const source = useTrip(duplicateId);
  const create = useCreateTrip();
  // One id per visit: a retried save returns the trip it already made.
  const [id] = useState(() => crypto.randomUUID());

  if (isPending || (duplicateId && source.isPending)) {
    return <LoadingState fullScreen label="Loading…" />;
  }
  if (list.length === 0) {
    return (
      <EmptyState
        className="min-h-svh"
        icon={Car}
        title="Add a vehicle first"
        description="Trips are recorded per vehicle in your garage."
        action={
          <Button asChild>
            <Link to="/garage/new">Add vehicle</Link>
          </Button>
        }
      />
    );
  }
  const today = accountToday();
  // A copy keeps its own vehicle.
  const vehicle = list.find((item) => item.id === source.data?.vehicleId) ?? requested ?? list[0]!;
  return (
    <TripForm
      mode="create"
      vehicles={list}
      defaultValues={
        source.data
          ? duplicateTripForm(source.data, today, vehicle.odometerKm)
          : newTripForm(today, vehicle.id, vehicle.odometerKm)
      }
      backTo={source.data ? `/trips/${source.data.id}` : "/trips"}
      onSave={(values) => create.mutateAsync({ ...values, id })}
      notice={!source.data && note && <LinkNotice>{note}</LinkNotice>}
    />
  );
}
