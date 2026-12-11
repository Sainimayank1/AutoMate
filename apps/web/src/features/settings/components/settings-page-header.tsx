import type { ReactNode } from "react";

import { PageHeader } from "@/components/common/page-header";
import { settingsCategory, type SettingsCategoryId } from "@/features/settings/settings-catalog";

/** A category page's title and description, as the overview lists them. */
export function SettingsPageHeader({
  id,
  actions,
}: {
  id: SettingsCategoryId;
  actions?: ReactNode;
}) {
  const { title, description } = settingsCategory(id);
  return <PageHeader title={title} description={description} actions={actions} />;
}
