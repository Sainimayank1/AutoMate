import { NotificationSettings } from "@/features/settings/components/notification-settings";
import { PreferencesGate } from "@/features/settings/components/preferences-gate";
import { SettingsPageHeader } from "@/features/settings/components/settings-page-header";

/** `/settings/notifications`: what AutoMate reminds you about, push, the daily email, quiet hours. */
export function Component() {
  return (
    <>
      <SettingsPageHeader id="notifications" />
      <PreferencesGate>
        <NotificationSettings />
      </PreferencesGate>
    </>
  );
}
