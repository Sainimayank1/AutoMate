import type {
  CreateReminderValues,
  NotificationCategory,
  NotificationItem,
  NotificationListQuery,
  NotificationSummary,
  PushConfig,
  PushSubscriptionValues,
  Reminder,
  ReminderListQuery,
  UpdateReminderValues,
} from "@automate/shared";
import { updateReminderSchema } from "@automate/shared";

import { request, requestPage } from "@/lib/api-client";
import { editable, saveAction, saveCreate, saveDelete, saveEdit } from "@/lib/offline/save";

export type NotificationListParams = Partial<NotificationListQuery>;
export type ReminderListParams = Partial<ReminderListQuery>;

/** How a queued notification action is listed: what was done, to which. Gone means done. */
const notice = (item: NotificationItem, verb: string, path = "") => ({
  entity: "notification",
  url: `/notifications/${item.id}${path}`,
  label: item.title,
  id: item.id,
  verb,
  goneIsDone: true,
});
const reminder = (title: string | undefined, id?: string, path = "") => ({
  entity: "reminder",
  url: id ? `/reminders/${id}${path}` : "/reminders",
  label: title ?? "Reminder",
});

/**
 * Notifications (M10): the inbox, its bell and the user's own reminders. Reading, snoozing and
 * dismissing, and every reminder change, wait on the device when the API doesn't answer.
 */
export const notificationsService = {
  list: (params: NotificationListParams) =>
    requestPage<NotificationItem>({ url: "/notifications", params }),
  summary: () => request<NotificationSummary>({ url: "/notifications/summary" }),
  setRead: (item: NotificationItem, read: boolean) =>
    saveEdit<NotificationItem>(notice(item, read ? "Marked read" : "Marked unread"), { read }),
  snooze: (item: NotificationItem, until: string) =>
    saveAction<NotificationItem>(notice(item, "Snoozed", "/snooze"), { until }),
  dismiss: (item: NotificationItem) => saveDelete(notice(item, "Dismissed")),
  /** Sent twice, nothing more changes. Replayed later, it also reads notices that came since. */
  readAll: (category?: NotificationCategory) =>
    saveAction<{ updated: number }>(
      {
        entity: "notification",
        id: `read-all:${category ?? "all"}`,
        url: "/notifications/read-all",
        label: "All notifications",
        verb: "Marked read",
      },
      category ? { category } : {},
    ),

  pushConfig: () => request<PushConfig>({ url: "/notifications/push/config" }),
  subscribePush: (subscription: PushSubscriptionValues) =>
    request<void>({ method: "POST", url: "/notifications/push/subscriptions", data: subscription }),
  unsubscribePush: (endpoint: string) =>
    request<void>({ method: "POST", url: "/notifications/push/unsubscribe", data: { endpoint } }),

  reminders: (params: ReminderListParams) => requestPage<Reminder>({ url: "/reminders", params }),
  createReminder: (values: CreateReminderValues) =>
    saveCreate<Reminder>(
      { ...reminder(values.title), refs: values.vehicleId ? [values.vehicleId] : [] },
      values,
    ),
  /** `seen`: the reminder as the page loaded it. */
  updateReminder: (seen: Reminder, values: UpdateReminderValues) =>
    saveEdit<Reminder>(
      { ...reminder(values.title ?? seen.title, seen.id), id: seen.id },
      values,
      seen,
    ),
  /** Done names its date, so sent twice it never moves a repeating one twice. */
  setReminderDone: (seen: Reminder, done: boolean) =>
    saveAction<Reminder>(
      {
        ...reminder(seen.title, seen.id, done ? "/done" : "/reopen"),
        id: seen.id,
        verb: done ? "Marked done" : "Back on the list",
      },
      done ? { dueDate: seen.dueDate } : undefined,
    ),
  removeReminder: (seen: Reminder) =>
    saveDelete(
      { ...reminder(seen.title, seen.id), id: seen.id },
      seen,
      editable(updateReminderSchema),
    ),

  /** Public: the token from the daily email's unsubscribe link turns that email off. */
  unsubscribeEmail: (token: string) =>
    request<void>({ method: "POST", url: "/email/unsubscribe", data: { token } }),
};
