import type {
  CreateReminderValues,
  NotificationCategory,
  NotificationItem,
  Reminder,
  UpdateReminderValues,
} from "@automate/shared";
import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { toast } from "sonner";

import {
  type NotificationListParams,
  notificationsService,
  type ReminderListParams,
} from "@/features/notifications/services/notifications-service";
import { answer, DELETED_ON_DEVICE, keptOnDevice } from "@/lib/offline/save";
import { formatDate } from "@/utils/format";

export const notificationKeys = {
  all: ["notifications"] as const,
  list: (params: NotificationListParams) => ["notifications", "list", params] as const,
  summary: ["notifications", "summary"] as const,
  reminders: (params: ReminderListParams) => ["reminders", params] as const,
};

/** What a change can touch: the inbox, the bell, reminders and the dashboard's action centre. */
function useRefresh() {
  const client = useQueryClient();
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: notificationKeys.all }),
      client.invalidateQueries({ queryKey: ["reminders"] }),
      client.invalidateQueries({ queryKey: ["dashboard"] }),
    ]);
}

export function useNotifications(params: NotificationListParams) {
  return useQuery({
    queryKey: notificationKeys.list(params),
    queryFn: () => notificationsService.list(params),
    placeholderData: keepPreviousData,
  });
}

/** The bell: kept fresh while the app is open. */
export const notificationSummaryQuery = () =>
  queryOptions({
    queryKey: notificationKeys.summary,
    queryFn: notificationsService.summary,
    staleTime: 30_000,
  });

export function useNotificationSummary() {
  return useQuery({ ...notificationSummaryQuery(), refetchInterval: 60_000 });
}

export function useSetRead() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ item, read }: { item: NotificationItem; read: boolean }) =>
      answer(await notificationsService.setRead(item, read)),
    // Kept on the device: quietly, as reading is.
    onSuccess: (saved) => (saved === null ? undefined : refresh()),
  });
}

export function useSnooze() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ item, until }: { item: NotificationItem; until: string }) =>
      answer(await notificationsService.snooze(item, until)),
    onSuccess: async (saved) => {
      if (keptOnDevice(saved)) return;
      await refresh();
      toast.success("Snoozed.");
    },
  });
}

export function useDismiss() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (item: NotificationItem) => answer(await notificationsService.dismiss(item)),
    onSuccess: (result) =>
      keptOnDevice(result, "Dismissed on this device. It will sync when you're back online.")
        ? undefined
        : refresh(),
  });
}

export function useReadAll() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (category?: NotificationCategory) =>
      answer(await notificationsService.readAll(category)),
    onSuccess: (saved) => (keptOnDevice(saved) ? undefined : refresh()),
  });
}

export function useReminders(params: ReminderListParams) {
  return useQuery({
    queryKey: notificationKeys.reminders(params),
    queryFn: () => notificationsService.reminders(params),
    placeholderData: keepPreviousData,
  });
}

/** The dialog shows field errors itself. */
export function useSaveReminder() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({
      editing,
      values,
    }: {
      /** The reminder being changed, as the page loaded it. */
      editing?: Reminder;
      values: CreateReminderValues | UpdateReminderValues;
    }) =>
      answer(
        editing
          ? await notificationsService.updateReminder(editing, values)
          : await notificationsService.createReminder(values as CreateReminderValues),
      ),
    onSuccess: async (saved, { editing }) => {
      if (keptOnDevice(saved)) return;
      await refresh();
      toast.success(editing ? "Reminder saved." : "Reminder added.");
    },
    onError: () => {},
  });
}

export function useReminderDone() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async ({ reminder, done }: { reminder: Reminder; done: boolean }) =>
      answer(await notificationsService.setReminderDone(reminder, done)),
    onSuccess: async (saved, { done }) => {
      if (keptOnDevice(saved)) return;
      await refresh();
      toast.success(
        done && saved.repeat !== "NONE"
          ? `Done. Next one on ${formatDate(saved.dueDate)}.`
          : done
            ? "Marked done."
            : "Back on your list.",
      );
    },
  });
}

export function useDeleteReminder() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (reminder: Reminder) =>
      answer(await notificationsService.removeReminder(reminder)),
    onSuccess: async (result) => {
      if (keptOnDevice(result, DELETED_ON_DEVICE)) return;
      await refresh();
      toast.success("Reminder deleted.");
    },
  });
}

/** The public unsubscribe page: it shows the outcome itself, so no error toast. */
export function useUnsubscribeEmail() {
  return useMutation({ mutationFn: notificationsService.unsubscribeEmail, onError: () => {} });
}
