import { PreferencesGate } from "@/features/settings/components/preferences-gate";
import { RegionalCard } from "@/features/settings/components/regional-card";
import { SettingsPageHeader } from "@/features/settings/components/settings-page-header";

/** `/settings/region`: the regional format (Stitch "Settings — Regional"). */
export function Component() {
  return (
    <>
      <SettingsPageHeader id="region" />
      <PreferencesGate>
        <RegionalCard />
      </PreferencesGate>
    </>
  );
}
