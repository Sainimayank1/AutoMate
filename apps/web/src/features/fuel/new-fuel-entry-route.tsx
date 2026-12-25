import { Car } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import { LinkNotice } from "@/components/common/link-notice";
import { EmptyState } from "@/components/feedback/empty-state";
import { ErrorState } from "@/components/feedback/error-state";
import { LoadingState } from "@/components/feedback/loading-state";
import { Button } from "@/components/ui/button";
import { FuelEntryForm } from "@/features/fuel/components/fuel-entry-form";
import { newFuelForm } from "@/features/fuel/components/fuel-form-model";
import { useCreateFuelEntry, useFuelEntries } from "@/features/fuel/hooks/use-fuel";
import { useRequestedVehicle } from "@/hooks/use-requested-vehicle";

/** `/fuel/new[?vehicle=<id>]`: log a fill-up, for the active vehicle unless another is named. */
export function Component() {
  const { vehicles, vehicle, note, isPending, isError, data, error, refetch } =
    useRequestedVehicle("fuel.create");
  // For the last price and payment method; the form still opens if this fails.
  const history = useFuelEntries(vehicle?.id);
  const create = useCreateFuelEntry();
  // Made here so a save retried (or queued offline) can't log the fill-up twice.
  const [id] = useState(() => crypto.randomUUID());

  if (isPending || (vehicle && history.isPending)) {
    return <LoadingState fullScreen label="Loading…" />;
  }
  if (isError && !data) {
    return (
      <ErrorState
        className="min-h-svh"
        title="Couldn't load your garage"
        error={error}
        onRetry={() => void refetch()}
      />
    );
  }
  if (!vehicle) {
    return (
      <EmptyState
        className="min-h-svh"
        icon={Car}
        title="Add a vehicle first"
        description="Fill-ups are logged against a vehicle in your garage."
        action={
          <Button asChild>
            <Link to="/garage/new">Add vehicle</Link>
          </Button>
        }
      />
    );
  }
  return (
    <FuelEntryForm
      mode="create"
      vehicles={vehicles}
      defaultValues={newFuelForm(vehicle, history.data?.items)}
      onSave={({ vehicleId, ...values }) =>
        create.mutateAsync({ vehicleId, values: { ...values, id } })
      }
      notice={note && <LinkNotice>{note}</LinkNotice>}
    />
  );
}
