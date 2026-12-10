import { ThemePreference } from "@automate/shared";
import { useTheme } from "next-themes";

import { Segmented } from "@/components/common/segmented";
import { PreferencesGate } from "@/features/settings/components/preferences-gate";
import { SettingsPageHeader } from "@/features/settings/components/settings-page-header";
import { SettingRow, SettingsSection } from "@/features/settings/components/settings-rows";
import { usePreferences, useUpdatePreferences } from "@/features/settings/hooks/use-settings";

/** `/settings/appearance`: the theme (the header and the account menu change it too). */
export function Component() {
  return (
    <>
      <SettingsPageHeader id="appearance" />
      <PreferencesGate>
        <ThemeCard />
      </PreferencesGate>
    </>
  );
}

function ThemeCard() {
  const preferences = usePreferences().data!;
  const update = useUpdatePreferences();
  const { setTheme } = useTheme();
  return (
    <SettingsSection>
      <SettingRow
        id="theme"
        title="Theme"
        titleId="theme-label"
        description="System follows your device. Saved to your account, so it follows you to every device; the header and the account menu change it too."
        control={
          <Segmented
            aria-labelledby="theme-label"
            className="grid w-full grid-cols-3 sm:w-72"
            value={preferences.theme}
            onChange={(theme) => {
              setTheme(theme.toLowerCase());
              update.mutate({ theme });
            }}
            options={[
              { value: ThemePreference.DARK, label: "Dark" },
              { value: ThemePreference.LIGHT, label: "Light" },
              { value: ThemePreference.SYSTEM, label: "System" },
            ]}
          />
        }
      />
    </SettingsSection>
  );
}
