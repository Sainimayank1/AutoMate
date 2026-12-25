import type { Vehicle } from "@automate/shared";
import { BellPlus, FileUp, Fuel, Gauge, Route, Wrench } from "lucide-react";
import { Link } from "react-router";

import { Can } from "@/components/common/can";
import { ReceiptCurrencyIcon } from "@/components/common/currency-icon";
import { PlateBadge } from "@/components/common/plate-badge";
import { VehicleImage } from "@/components/common/vehicle-image";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  FUEL_TYPE_LABELS,
  OWNERSHIP_LABELS,
  TRANSMISSION_LABELS,
  vehicleName,
} from "@/features/garage/constants";
import { formatDistance, formatRegistration } from "@/utils/format";

const label = "text-xs text-muted-foreground";

/**
 * Stitch "Dashboard" vehicle hero: the active vehicle, its odometer and the quick actions that
 * exist today. Deviation: the design system's vehicle visual instead of a photo (photos need file
 * storage, not in this project).
 */
export function VehicleHero({ vehicle }: { vehicle: Vehicle }) {
  const specs = [
    vehicle.variant,
    vehicle.engineCapacityCc && `${(vehicle.engineCapacityCc / 1000).toFixed(1)}L`,
    FUEL_TYPE_LABELS[vehicle.fuelType],
    TRANSMISSION_LABELS[vehicle.transmission],
    vehicle.manufacturingYear,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <section
      aria-label="Active vehicle"
      className="grid h-full grid-cols-1 overflow-hidden rounded-xl border bg-card md:grid-cols-12"
    >
      <VehicleImage
        make={vehicle.make}
        model={vehicle.model}
        photo={vehicle.photo}
        showLabel={false}
        className="min-h-36 md:col-span-5 md:min-h-56"
      >
        <PlateBadge
          value={formatRegistration(vehicle.registrationNumber)}
          className="absolute right-4 bottom-4"
        />
      </VehicleImage>
      <div className="flex flex-col justify-between gap-5 p-5 md:col-span-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <span className={label}>Active vehicle</span>
            <h2 className="mt-1 font-heading text-xl font-medium">{vehicleName(vehicle)}</h2>
            {specs && <p className="mt-0.5 text-sm text-muted-foreground">{specs}</p>}
            <Badge variant="outline" className="mt-2 text-muted-foreground">
              {OWNERSHIP_LABELS[vehicle.ownershipType]}
            </Badge>
          </div>
          <div>
            <span className={`${label} block`}>Odometer</span>
            <span className="mt-0.5 block font-mono text-lg font-medium text-brand tabular-nums">
              {formatDistance(vehicle.odometerKm)}
            </span>
          </div>
        </div>
        <div className="flex flex-col gap-2.5 border-t pt-4">
          <span className={label}>Quick actions</span>
          {/* One swipeable row on phones, running to the card edges; wraps from md. */}
          <div className="no-scrollbar -mx-5 -my-1 flex gap-2 overflow-x-auto px-5 py-1 md:m-0 md:flex-wrap md:overflow-visible md:p-0">
            <Can to="fuel.create" on={vehicle.id}>
              <Button asChild size="sm">
                <Link to="/fuel/new">
                  <Fuel data-icon="inline-start" />
                  Add fuel
                </Link>
              </Button>
            </Can>
            <Can to="expense.create" on={vehicle.id}>
              <Button asChild size="sm" variant="outline">
                <Link to="/expenses/new">
                  <ReceiptCurrencyIcon data-icon="inline-start" />
                  Add expense
                </Link>
              </Button>
            </Can>
            <Can to="maintenance.create" on={vehicle.id}>
              <Button asChild size="sm" variant="outline">
                <Link to="/maintenance/records/new">
                  <Wrench data-icon="inline-start" />
                  Add service record
                </Link>
              </Button>
            </Can>
            <Can to="trips.create" on={vehicle.id}>
              <Button asChild size="sm" variant="outline">
                <Link to={`/trips/new?vehicle=${vehicle.id}`}>
                  <Route data-icon="inline-start" />
                  Log trip
                </Link>
              </Button>
            </Can>
            <Can to="documents.manage" on={vehicle.id}>
              <Button asChild size="sm" variant="outline">
                <Link to="/documents/new">
                  <FileUp data-icon="inline-start" />
                  Add document
                </Link>
              </Button>
            </Can>
            <Button asChild size="sm" variant="outline">
              <Link to={`/notifications/reminders?new=1&vehicle=${vehicle.id}`}>
                <BellPlus data-icon="inline-start" />
                Add reminder
              </Link>
            </Button>
            <Can to="vehicle.update" on={vehicle.id}>
              <Button asChild size="sm" variant="outline">
                <Link to={`/garage/${vehicle.id}/edit`}>
                  <Gauge data-icon="inline-start" />
                  Update odometer
                </Link>
              </Button>
            </Can>
            <Button asChild size="sm" variant="ghost">
              <Link to={`/garage/${vehicle.id}`}>View in Garage</Link>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
