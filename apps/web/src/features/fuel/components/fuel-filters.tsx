import { FUELS_FOR_VEHICLE, FuelType, type Vehicle } from "@automate/shared";
import { format, parseISO } from "date-fns";

import { DatePicker } from "@/components/common/date-picker";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ALL, type FuelFilterState } from "@/features/fuel/hooks/use-fuel-filters";
import { FUEL_TYPE_LABELS, vehicleName } from "@/features/garage/constants";
import { datePattern } from "@/utils/format";

/** Vehicle, from, to and fuel; the fuels offered are those of the vehicles in scope. */
export function FuelFilters({
  filters,
  vehicles,
  label,
}: {
  filters: FuelFilterState;
  vehicles: Vehicle[];
  label: string;
}) {
  const inScope = filters.query.vehicleId
    ? vehicles.filter((vehicle) => vehicle.id === filters.query.vehicleId)
    : vehicles;
  const fuels = Object.values(FuelType).filter((fuel) =>
    inScope.some((vehicle) => FUELS_FOR_VEHICLE[vehicle.fuelType].includes(fuel)),
  );
  const { from, to } = filters.query;
  return (
    <section aria-label={label} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="fuel-map-vehicle">Vehicle</Label>
        <Select value={filters.vehicle} onValueChange={(value) => filters.set({ vehicle: value })}>
          <SelectTrigger id="fuel-map-vehicle" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {vehicles.map((vehicle) => (
              <SelectItem key={vehicle.id} value={vehicle.id}>
                {vehicleName(vehicle)}
              </SelectItem>
            ))}
            <SelectItem value={ALL}>All vehicles</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {/* Below lg: vehicle and fuel on the first row, the dates on the second (Stitch mobile). */}
      <div className="flex flex-col gap-1.5 max-lg:order-last">
        <Label htmlFor="fuel-map-from">From</Label>
        <DatePicker
          id="fuel-map-from"
          value={from ? parseISO(from) : undefined}
          onChange={(date) => filters.set({ from: date ? format(date, "yyyy-MM-dd") : null })}
          disabledDates={{ after: to ? parseISO(to) : new Date() }}
          placeholder={datePattern()}
        />
      </div>
      <div className="flex flex-col gap-1.5 max-lg:order-last">
        <Label htmlFor="fuel-map-to">To</Label>
        <DatePicker
          id="fuel-map-to"
          value={to ? parseISO(to) : undefined}
          onChange={(date) => filters.set({ to: date ? format(date, "yyyy-MM-dd") : null })}
          disabledDates={[{ after: new Date() }, ...(from ? [{ before: parseISO(from) }] : [])]}
          placeholder={datePattern()}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="fuel-map-fuel">Fuel type</Label>
        <Select
          value={filters.query.fuelType ?? ALL}
          onValueChange={(value) => filters.set({ fuel: value === ALL ? null : value })}
        >
          <SelectTrigger id="fuel-map-fuel" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All fuels</SelectItem>
            {fuels.map((fuel) => (
              <SelectItem key={fuel} value={fuel}>
                {FUEL_TYPE_LABELS[fuel]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </section>
  );
}
