import type { Vehicle } from "@automate/shared";
import { Car } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { PageContainer } from "@/components/common/page-container";
import { PageHeader } from "@/components/common/page-header";
import { EmptyState } from "@/components/feedback/empty-state";
import { ErrorState } from "@/components/feedback/error-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FUEL_TYPE_LABELS, vehicleName } from "@/features/garage/constants";
import { useActiveVehicle } from "@/hooks/use-active-vehicle";
import { formatRegistration } from "@/utils/format";

/** The module's tabs, each a route. */
const TABS = [
  { value: "overview", label: "Overview", path: "/diagnostics" },
  { value: "live", label: "Live data", path: "/diagnostics/live" },
  { value: "codes", label: "Fault codes", path: "/diagnostics/codes" },
  { value: "history", label: "History", path: "/diagnostics/history" },
] as const;

/**
 * Stitch "Diagnostics" screens: the header with the vehicle chip and the tabs above every tab
 * page. Diagnostics are read for the active vehicle, so the garage's states are handled here.
 */
export function DiagnosticsLayout({
  tab,
  children,
}: {
  tab: (typeof TABS)[number]["value"];
  children: (vehicle: Vehicle) => ReactNode;
}) {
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
    content = (
      <div className="grid gap-6 lg:grid-cols-12" aria-busy="true" aria-label="Loading">
        <Skeleton className="h-64 rounded-xl lg:col-span-8" />
        <Skeleton className="h-64 rounded-xl lg:col-span-4" />
      </div>
    );
  } else if (!vehicle) {
    content = (
      <EmptyState
        className="rounded-xl border border-dashed"
        icon={Car}
        title="Add a vehicle first"
        description="Diagnostics are read for a vehicle in your garage."
        action={
          <Button asChild>
            <Link to="/garage/new">Add vehicle</Link>
          </Button>
        }
      />
    );
  } else {
    content = children(vehicle);
  }

  return (
    <PageContainer>
      <PageHeader
        title="Diagnostics"
        description="Live engine data and fault codes from your car's OBD-II port"
        actions={
          vehicle && (
            <span className="rounded-md border bg-card px-2.5 py-1 font-mono text-xs text-muted-foreground tabular-nums">
              {vehicleName(vehicle)} · {formatRegistration(vehicle.registrationNumber)} ·{" "}
              {FUEL_TYPE_LABELS[vehicle.fuelType]}
            </span>
          )
        }
      />
      <Tabs value={tab}>
        <TabsList aria-label="Diagnostics sections">
          {TABS.map((item) => (
            <TabsTrigger key={item.value} value={item.value} asChild>
              <Link to={item.path}>{item.label}</Link>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {content}
    </PageContainer>
  );
}
