import { SettingsPageHeader } from "@/features/settings/components/settings-page-header";
import { SettingRow, SettingsSection } from "@/features/settings/components/settings-rows";
import { formatDateTime } from "@/utils/format";

declare const __BUILD_ID__: string;

/**
 * `/settings/about` (Stitch "Settings — About"): when this copy was built (the same build id the
 * API checks against `MIN_WEB_CLIENT`) and its licence. No links, by decision (assessment §11).
 */
export function Component() {
  return (
    <>
      <SettingsPageHeader id="about" />
      <SettingsSection>
        <SettingRow
          id="build"
          title="Build"
          control={
            <span className="font-mono text-sm text-muted-foreground tabular-nums">
              {formatDateTime(__BUILD_ID__)}
            </span>
          }
        />
        <SettingRow
          id="licence"
          title="Licence"
          control={
            <span className="text-sm text-muted-foreground">
              GNU Affero General Public License v3.0
            </span>
          }
        />
      </SettingsSection>
    </>
  );
}
