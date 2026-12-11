import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { vehicleName } from "@/features/garage/constants";
import { useVehicles } from "@/features/garage/hooks/use-vehicles";
import { PreferencesGate } from "@/features/settings/components/preferences-gate";
import { QuickAddCard } from "@/features/settings/components/quick-add-card";
import { SettingsPageHeader } from "@/features/settings/components/settings-page-header";
import { SettingRow, SettingsSection } from "@/features/settings/components/settings-rows";
import { usePreferences, useUpdatePreferences } from "@/features/settings/hooks/use-settings";

const FIRST_VEHICLE = "first";

/** `/settings/vehicles`: the default vehicle, fill-up locations and quick-add links. */
export function Component() {
  return (
    <>
      <SettingsPageHeader id="vehicles" />
      <PreferencesGate>
        <VehiclePreferencesCard />
      </PreferencesGate>
      <QuickAddCard />
    </>
  );
}

function VehiclePreferencesCard() {
  const preferences = usePreferences().data!;
  const update = useUpdatePreferences();
  const vehicles = useVehicles();
  return (
    <SettingsSection
      title="Vehicle preferences"
      description="Saved to your account, so they follow you to every device"
    >
      <SettingRow
        id="default-vehicle"
        title={<label htmlFor="default-vehicle-select">Default vehicle</label>}
        description="Selected each time you sign in. Switching vehicles in the sidebar changes only this device, until you next sign in."
        control={
          <Select
            value={preferences.defaultVehicleId ?? FIRST_VEHICLE}
            onValueChange={(value) =>
              update.mutate({ defaultVehicleId: value === FIRST_VEHICLE ? null : value })
            }
          >
            <SelectTrigger
              id="default-vehicle-select"
              className="w-full data-[size=default]:h-10 sm:w-64"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={FIRST_VEHICLE}>The first vehicle in your garage</SelectItem>
              {(vehicles.data ?? []).map((vehicle) => (
                <SelectItem key={vehicle.id} value={vehicle.id}>
                  {vehicleName(vehicle)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />
      <SettingRow
        id="fill-up-locations"
        title="Record fill-up locations"
        description="The fuel form records where you are when it opens, for the Stations map. Off, it records a location only when you tap to."
        control={
          <Switch
            checked={preferences.fuelLocation}
            onCheckedChange={(on) => update.mutate({ fuelLocation: on })}
            aria-label="Record fill-up locations"
          />
        }
      />
    </SettingsSection>
  );
}
