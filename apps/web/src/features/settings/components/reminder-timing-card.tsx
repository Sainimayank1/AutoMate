import type { ReminderTiming } from "@automate/shared";

import { Input } from "@/components/ui/input";
import { SettingRow, SettingsSection } from "@/features/settings/components/settings-rows";
import { usePreferences, useUpdatePreferences } from "@/features/settings/hooks/use-settings";
import { useRegionalStore } from "@/stores/regional-store";
import { distanceLabel } from "@/utils/format";
import { distanceConversion } from "@/utils/unit-conversion";

type LeadKey = "serviceLeadDays" | "serviceLeadKm" | "paymentDays";

/**
 * How early reminders come, per reminder, named as on the Notifications page; a record's own lead
 * (a schedule's, a payment's) still wins. Saved on blur; a value the API refuses snaps back.
 */
export function ReminderTimingCard() {
  const { reminderTiming } = usePreferences().data!;
  const update = useUpdatePreferences();
  const save = (change: Partial<ReminderTiming>) => update.mutate({ reminderTiming: change });
  const regional = useRegionalStore((state) => state.regional);
  const whole = (value: string) => (/^\d+$/.test(value.trim()) ? Number(value) : null);
  const lead = (key: LeadKey, label: string) => {
    // The lead distance is kept in km and shown in the account's unit.
    const conversion = key === "serviceLeadKm" ? distanceConversion(regional, 0, 0) : null;
    const shown = String(reminderTiming[key]);
    const text = conversion ? (conversion.show(shown) ?? shown) : shown;
    return (
      <Input
        key={reminderTiming[key]}
        inputMode="numeric"
        defaultValue={text}
        aria-label={label}
        className="h-10 w-24 tabular-nums"
        onBlur={(event) => {
          // Untouched: nothing to save (miles to km and back could round).
          if (event.target.value.trim() === text) return;
          const value = whole(event.target.value);
          const stored =
            value !== null && conversion ? whole(conversion.store(String(value)) ?? "") : value;
          if (stored === null) event.target.value = text;
          else if (stored !== reminderTiming[key]) save({ [key]: stored });
        }}
      />
    );
  };
  const days = reminderTiming.documentDays.join(", ");
  const unit = "shrink-0 text-xs text-muted-foreground";
  return (
    <SettingsSection
      id="reminder-timing"
      title="Reminder timing"
      description="Defaults for new records; a record's own setting wins. Saved when you leave a field."
    >
      <SettingRow
        title="Document expiry"
        description="Days before a document expires, comma-separated"
        control={
          <span className="flex items-center gap-2">
            <Input
              key={days}
              defaultValue={days}
              placeholder="30, 7, 1"
              aria-label="Document expiry: days before"
              className="h-10 w-32 tabular-nums"
              onBlur={(event) => {
                const parts = event.target.value.split(",").map(whole);
                if (!parts.length || parts.some((part) => part === null)) {
                  event.target.value = days;
                } else if (parts.join(", ") !== days) {
                  save({ documentDays: parts as number[] });
                }
              }}
            />
            <span className={unit}>days</span>
          </span>
        }
      />
      <SettingRow
        title="Recurring payments & EMIs"
        description="Days before a payment is due"
        control={
          <span className="flex items-center gap-2">
            {lead("paymentDays", "Recurring payments & EMIs: days before")}
            <span className={unit}>days</span>
          </span>
        }
      />
      <SettingRow title="Service due" description="By date or distance, whichever comes first">
        <div className="flex flex-wrap gap-4">
          <span className="flex items-center gap-2">
            {lead("serviceLeadDays", "Service due: days before")}
            <span className={unit}>days before</span>
          </span>
          <span className="flex items-center gap-2">
            {lead("serviceLeadKm", `Service due: ${distanceLabel()} before`)}
            <span className={unit}>{distanceLabel()} before</span>
          </span>
        </div>
      </SettingRow>
    </SettingsSection>
  );
}
