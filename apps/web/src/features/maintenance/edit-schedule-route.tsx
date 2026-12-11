import { SearchX } from "lucide-react";
import { Link, useParams } from "react-router";

import { EmptyState } from "@/components/feedback/empty-state";
import { ErrorState } from "@/components/feedback/error-state";
import { LoadingState } from "@/components/feedback/loading-state";
import { Button } from "@/components/ui/button";
import { ScheduleForm } from "@/features/maintenance/components/schedule-form";
import { editScheduleForm } from "@/features/maintenance/components/schedule-form-model";
import { useSchedule, useUpdateSchedule } from "@/features/maintenance/hooks/use-maintenance";
import { useActiveVehicle } from "@/hooks/use-active-vehicle";
import { isNotFound } from "@/lib/api-error";

/**
 * `/maintenance/schedules/:scheduleId/edit`: a schedule of the active vehicle. The whole form is
 * sent (switching Repeats ↔ Once clears the other kind's fields); the API merges and re-checks.
 */
export function Component() {
  const { scheduleId = "" } = useParams();
  const garage = useActiveVehicle();
  const vehicle = garage.activeVehicle;
  const schedule = useSchedule(vehicle?.id ?? "", scheduleId, !!vehicle);
  const update = useUpdateSchedule(vehicle?.id ?? "", scheduleId);

  if (garage.isPending || (vehicle && schedule.isPending)) {
    return <LoadingState fullScreen label="Loading…" />;
  }
  // Not found only when the server says so: offline or failing, the record may well exist.
  if (!schedule.data && schedule.error && !isNotFound(schedule.error)) {
    return (
      <ErrorState
        className="min-h-svh"
        title="Couldn't load this schedule"
        error={schedule.error}
        onRetry={() => void schedule.refetch()}
      />
    );
  }
  if (!vehicle || !schedule.data) {
    return (
      <EmptyState
        className="min-h-svh"
        icon={SearchX}
        title="Schedule not found"
        description="It may have been deleted, or it belongs to another vehicle."
        action={
          <Button variant="outline" asChild>
            <Link to="/maintenance/schedules">Back to schedules</Link>
          </Button>
        }
      />
    );
  }
  return (
    <ScheduleForm
      mode="edit"
      vehicle={vehicle}
      defaultValues={editScheduleForm(schedule.data)}
      onSave={(values) => update.mutateAsync(values)}
    />
  );
}
