import { CalendarFeedCard } from "@/features/settings/components/calendar-feed-card";
import { PreferencesGate } from "@/features/settings/components/preferences-gate";
import { ReminderTimingCard } from "@/features/settings/components/reminder-timing-card";
import { SettingsPageHeader } from "@/features/settings/components/settings-page-header";

/** `/settings/reminders`: reminder timing defaults and the private calendar feed. */
export function Component() {
  return (
    <>
      <SettingsPageHeader id="reminders" />
      <PreferencesGate>
        <ReminderTimingCard />
        <CalendarFeedCard />
      </PreferencesGate>
    </>
  );
}
