import { ConnectedApps } from "@/features/settings/components/connected-apps";
import { SettingsPageHeader } from "@/features/settings/components/settings-page-header";

/** `/settings/apps`: apps and scripts that can use this account over MCP. */
export function Component() {
  return (
    <>
      <SettingsPageHeader id="apps" />
      <ConnectedApps />
    </>
  );
}
