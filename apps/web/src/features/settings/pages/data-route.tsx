import { SettingsPageHeader } from "@/features/settings/components/settings-page-header";
import {
  SettingRow,
  SettingsLinkRow,
  SettingsSection,
} from "@/features/settings/components/settings-rows";
import { offlineEnabled } from "@/lib/env";

/**
 * `/settings/data` (Stitch "Settings — Data & privacy"): the way to Backup & Export, what's kept
 * where (facts only, no controls), and the way to deleting the account, which stays on Account.
 */
export function Component() {
  return (
    <>
      <SettingsPageHeader id="data" />
      <SettingsSection>
        <SettingsLinkRow
          id="backup"
          to="/backup"
          title="Backup & export"
          description="Download your records, restore a backup or move a vehicle"
        />
      </SettingsSection>
      <SettingsSection id="kept-where" title="What's kept where">
        <SettingRow
          title="Your account"
          description="Records, files and preferences, on AutoMate's server"
        />
        <SettingRow
          title="This browser"
          description={`Theme, active vehicle, formats, recent searches and a few display choices${
            offlineEnabled()
              ? "; with offline use, a copy of your records and the changes waiting to sync"
              : ""
          }`}
        />
        <SettingRow
          title="Fill-up location"
          description="Only when you allow it, saved with that fill-up"
        />
      </SettingsSection>
      <SettingsSection>
        <SettingsLinkRow id="privacy-policy" to="/privacy" title="Privacy Policy" />
        <SettingsLinkRow id="terms" to="/terms" title="Terms of Service" />
      </SettingsSection>
      <SettingsSection>
        <SettingsLinkRow
          to="/settings/account#delete-account"
          title="Delete your account"
          destructive
        />
      </SettingsSection>
    </>
  );
}
