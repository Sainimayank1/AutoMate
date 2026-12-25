import { dtcCodeSchema } from "@automate/shared";
import { Car } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";

import { LinkNotice } from "@/components/common/link-notice";
import { EmptyState } from "@/components/feedback/empty-state";
import { ErrorState } from "@/components/feedback/error-state";
import { LoadingState } from "@/components/feedback/loading-state";
import { Button } from "@/components/ui/button";
import { RecordForm } from "@/features/maintenance/components/record-form";
import {
  newRecordForm,
  newRecordFromFaultCode,
  newRecordFromInspection,
} from "@/features/maintenance/components/record-form-model";
import {
  useComponents,
  useCreateServiceRecord,
  useInspection,
  useSchedules,
} from "@/features/maintenance/hooks/use-maintenance";
import { useRequestedVehicle } from "@/hooks/use-requested-vehicle";
import { accountToday } from "@/utils/account-time";

/**
 * `/maintenance/records/new[?vehicle=<id>][&schedule=<id> | &inspection=<id> | &faultCode=<code>]`:
 * log a service for the active vehicle unless another is named, completing a schedule, repairing
 * an inspection's issues or a repair for a fault code (Diagnostics' "Log repair": linked, never
 * marked repaired).
 */
export function Component() {
  const { vehicle, note, isPending, isError, data, error, refetch } =
    useRequestedVehicle("maintenance.create");
  const [params] = useSearchParams();
  const parts = useComponents(vehicle?.id, { pageSize: 100 });
  const schedules = useSchedules(vehicle?.id, { pageSize: 100 });
  const inspectionId = params.get("inspection") ?? "";
  const inspection = useInspection(vehicle?.id ?? "", inspectionId);
  const faultCode = dtcCodeSchema.safeParse(params.get("faultCode")?.toUpperCase()).data;
  const create = useCreateServiceRecord(vehicle?.id ?? "");
  // One id per visit: a retried save returns the record it already made.
  const [id] = useState(() => crypto.randomUUID());

  if (isPending || (vehicle && (schedules.isPending || (inspectionId && inspection.isPending)))) {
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
        description="Maintenance is tracked per vehicle in your garage."
        action={
          <Button asChild>
            <Link to="/garage/new">Add vehicle</Link>
          </Button>
        }
      />
    );
  }
  const list = schedules.data?.items ?? [];
  const completing = list.find((schedule) => schedule.id === params.get("schedule"));
  return (
    <RecordForm
      mode="create"
      vehicle={vehicle}
      schedules={list}
      components={parts.data?.items ?? []}
      completing={completing}
      fromFaultCode={faultCode}
      defaultValues={
        inspection.data
          ? newRecordFromInspection(accountToday(), inspection.data)
          : faultCode
            ? newRecordFromFaultCode(accountToday(), faultCode)
            : newRecordForm(accountToday(), completing)
      }
      backTo={
        inspection.data
          ? `/maintenance/inspections/${inspection.data.id}`
          : completing
            ? `/maintenance/schedules/${completing.id}`
            : faultCode
              ? "/diagnostics/history"
              : "/maintenance"
      }
      onSave={(values) => create.mutateAsync({ ...values, id })}
      notice={note && <LinkNotice>{note}</LinkNotice>}
    />
  );
}
