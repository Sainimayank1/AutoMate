import { clockName, EMAIL_DIGEST_TIME, type NotificationPreferences } from "@automate/shared";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { usePushDevice } from "@/features/notifications/hooks/use-push";
import { SettingRow, SettingsSection } from "@/features/settings/components/settings-rows";
import { usePreferences, useUpdatePreferences } from "@/features/settings/hooks/use-settings";
import { accountTimeZone } from "@/utils/account-time";
import { formatDateTime } from "@/utils/format";

const REMINDERS: {
  key: Exclude<keyof NotificationPreferences, "enabled">;
  label: string;
  detail: string;
}[] = [
  {
    key: "documents",
    label: "Document expiry",
    detail: "Before RC, insurance, PUC and other papers expire, as set on each document",
  },
  { key: "maintenance", label: "Service due", detail: "By date or km, whichever comes first" },
  {
    key: "payments",
    label: "Recurring payments & EMIs",
    detail: "When a payment is due and when it's overdue",
  },
  { key: "trips", label: "Trip reminders", detail: "Before a planned trip" },
  {
    key: "fuel",
    label: "Mileage drops",
    detail: "When a full tank's mileage is well below your vehicle's average",
  },
  {
    key: "monthlySummary",
    label: "Monthly summary",
    detail: "An in-app summary of last month's running cost on the 1st",
  },
];

/**
 * `/settings/notifications` (Stitch "Settings — Category", the Notifications page): the master
 * switch, what you're reminded about, how (push, the daily email, security emails), and quiet
 * hours. Every switch saves at once. Off, the master switch disables the rest but keeps them.
 */
export function NotificationSettings() {
  const { notifications } = usePreferences().data!;
  const update = useUpdatePreferences();
  const set = (change: Partial<NotificationPreferences>) =>
    update.mutate({ notifications: change });
  const off = !notifications.enabled;
  return (
    <>
      <SettingsSection>
        <SettingRow
          id="notifications"
          title="Notifications"
          description="Off: no reminders at all"
          control={
            <Switch
              checked={notifications.enabled}
              onCheckedChange={(enabled) => set({ enabled })}
              aria-label="Notifications"
            />
          }
        />
      </SettingsSection>
      <SettingsSection
        title="What you're reminded about"
        description={off ? "Notifications are off: no reminders at all." : undefined}
      >
        {REMINDERS.map((reminder) => (
          <SettingRow
            key={reminder.key}
            id={`reminder-${reminder.key}`}
            title={reminder.label}
            description={reminder.detail}
            control={
              <Switch
                checked={notifications[reminder.key]}
                disabled={off}
                onCheckedChange={(checked) => set({ [reminder.key]: checked })}
                aria-label={reminder.label}
              />
            }
          />
        ))}
      </SettingsSection>
      <SettingsSection title="How you're reminded">
        <PushRow disabled={off} />
        <EmailRow disabled={off} />
        <SettingRow
          id="security-emails"
          title="Security emails"
          description="Always sent, such as when your password changes. They can't be turned off."
        />
      </SettingsSection>
      <SettingsSection>
        <QuietHoursRow />
      </SettingsSection>
    </>
  );
}

/**
 * This browser or phone: push on or off. AutoMate's switch and the browser's permission are told
 * apart: the second line says what the browser allows.
 */
function PushRow({ disabled }: { disabled: boolean }) {
  const push = usePushDevice();
  const permission = push.supported ? Notification.permission : undefined;
  const browser = !push.supported
    ? "This browser can't receive push notifications."
    : !push.configured
      ? "Push isn't set up on the server yet."
      : push.blocked
        ? "Blocked in this browser's site settings: allow notifications for AutoMate there first."
        : permission === "granted"
          ? "Allowed in this browser."
          : "The browser asks for permission when you turn it on.";
  const unavailable = !push.supported || !push.configured || push.blocked;
  return (
    <SettingRow
      id="push"
      title="Push to this device"
      description={
        <>
          <p>Reminders arrive here even when AutoMate is closed.</p>
          <p>{browser}</p>
        </>
      }
      control={
        <Switch
          checked={push.on}
          disabled={disabled || unavailable || push.pending}
          onCheckedChange={(on) => (on ? push.enable() : push.disable())}
          aria-label="Push to this device"
        />
      }
    />
  );
}

/** The daily reminder email (opt-in): what's new and urgent or due since it was turned on. */
function EmailRow({ disabled }: { disabled: boolean }) {
  const { notifications, emailLastSentAt } = usePreferences().data!;
  const update = useUpdatePreferences();
  return (
    <SettingRow
      id="daily-email"
      title="Daily email"
      description={
        <>
          <p>
            One email around {EMAIL_DIGEST_TIME} {clockName(accountTimeZone())} when something
            urgent or due is new. Starts from when you turn it on.
          </p>
          {notifications.email && (
            <p className="tabular-nums">
              {emailLastSentAt ? `Last sent ${formatDateTime(emailLastSentAt)}` : "None sent yet"}
            </p>
          )}
        </>
      }
      control={
        <Switch
          checked={notifications.email}
          disabled={disabled}
          onCheckedChange={(email) => update.mutate({ notifications: { email } })}
          aria-label="Daily email"
        />
      }
    />
  );
}

/** No pushes between two times on the account's clock; they arrive when it ends. */
function QuietHoursRow() {
  const { quietHours } = usePreferences().data!;
  const update = useUpdatePreferences();
  const save = (start: string, end: string) => {
    if (start && end && start !== end) update.mutate({ quietHours: { start, end } });
  };
  return (
    <SettingRow
      id="quiet-hours"
      title="Quiet hours"
      description="No pushes in between; they arrive when it ends. Email and the inbox aren't affected."
      control={
        <Switch
          checked={!!quietHours}
          onCheckedChange={(on) =>
            update.mutate({ quietHours: on ? { start: "22:00", end: "07:00" } : null })
          }
          aria-label="Quiet hours"
        />
      }
    >
      {quietHours && (
        <div className="grid grid-cols-2 gap-3 border-t pt-3 sm:max-w-xs">
          <Label className="flex flex-col items-start gap-1.5 text-xs font-normal text-muted-foreground">
            From
            <Input
              type="time"
              defaultValue={quietHours.start}
              className="h-10 tabular-nums"
              onBlur={(event) => save(event.target.value, quietHours.end)}
            />
          </Label>
          <Label className="flex flex-col items-start gap-1.5 text-xs font-normal text-muted-foreground">
            Until
            <Input
              type="time"
              defaultValue={quietHours.end}
              className="h-10 tabular-nums"
              onBlur={(event) => save(quietHours.start, event.target.value)}
            />
          </Label>
        </div>
      )}
    </SettingRow>
  );
}
