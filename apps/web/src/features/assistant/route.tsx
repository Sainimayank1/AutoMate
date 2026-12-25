import type { Vehicle } from "@automate/shared";
import { canOnVehicle } from "@automate/shared";
import { BookOpenText, Car, Lock, PlugZap } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { PageContainer } from "@/components/common/page-container";
import { PageHeader } from "@/components/common/page-header";
import { EmptyState } from "@/components/feedback/empty-state";
import { ErrorState } from "@/components/feedback/error-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { FUEL_TYPE_LABELS, vehicleName } from "@/features/garage/constants";
import { useActiveVehicle } from "@/hooks/use-active-vehicle";
import { roleOn } from "@/hooks/use-can";
import { formatRegistration } from "@/utils/format";

import { Conversation } from "./components/conversation";
import { useAssistantStatus } from "./hooks/use-assistant";

/**
 * Assistant (M9): questions about the active vehicle, answered from its owner's manual with the
 * pages they came from. Stitch: "Assistant — Desktop / Mobile" and "Assistant — Empty — Desktop /
 * Mobile".
 */
export function Component() {
  const garage = useActiveVehicle();
  const vehicle = garage.activeVehicle;

  let content: ReactNode;
  if (garage.isError && !garage.data) {
    content = (
      <ErrorState
        title="Couldn't load your garage"
        error={garage.error}
        onRetry={() => void garage.refetch()}
      />
    );
  } else if (garage.isPending) {
    content = <Loading />;
  } else if (!vehicle) {
    content = (
      <EmptyState
        className="rounded-xl border border-dashed"
        icon={Car}
        title="Add a vehicle first"
        description="The assistant answers from your car's owner's manual."
        action={
          <Button asChild>
            <Link to="/garage/new">Add vehicle</Link>
          </Button>
        }
      />
    );
  } else if (!canOnVehicle(roleOn(vehicle), "assistant.use")) {
    content = (
      <EmptyState
        className="rounded-xl border border-dashed"
        icon={Lock}
        title="Not part of your role"
        description={`Viewers can't ask about ${vehicleName(vehicle)}. Its owner can change your role.`}
      />
    );
  } else {
    content = <VehicleAssistant key={vehicle.id} vehicle={vehicle} />;
  }

  return (
    <PageContainer>
      <PageHeader
        title="Assistant"
        description="Answers about your car from its owner's manual"
        actions={
          vehicle && (
            <span className="rounded-md border bg-card px-2.5 py-1 font-mono text-xs text-muted-foreground tabular-nums">
              {vehicleName(vehicle)} · {formatRegistration(vehicle.registrationNumber)} ·{" "}
              {FUEL_TYPE_LABELS[vehicle.fuelType]}
            </span>
          )
        }
      />
      {content}
    </PageContainer>
  );
}

function VehicleAssistant({ vehicle }: { vehicle: Vehicle }) {
  const status = useAssistantStatus(vehicle.id);

  if (status.isError && !status.data) {
    return (
      <ErrorState
        title="Couldn't open the assistant"
        error={status.error}
        onRetry={() => void status.refetch()}
      />
    );
  }
  if (status.isPending) return <Loading />;
  if (!status.data.configured) {
    return (
      <EmptyState
        className="rounded-xl border border-dashed"
        icon={PlugZap}
        title="The assistant isn't set up"
        description="This AutoMate server isn't connected to a manual service yet. Everything else works as usual."
      />
    );
  }
  if (!status.data.manual) {
    return (
      <EmptyState
        className="rounded-xl border border-dashed"
        icon={BookOpenText}
        title="No owner's manual for this car yet"
        description={`Manuals are added model by model. When the ${vehicleName(vehicle)}'s manual is added, you can ask about it here.`}
      />
    );
  }
  return <Conversation vehicle={vehicle} manual={status.data.manual} />;
}

function Loading() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-20 rounded-xl" />
      <Skeleton className="h-40 rounded-xl" />
    </div>
  );
}
