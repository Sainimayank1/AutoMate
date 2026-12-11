import type { UpdatePreferencesValues, UserPreferences, UserProfile } from "@automate/shared";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { dropBrowserPush } from "@/features/notifications/hooks/use-push";
import { settingsService } from "@/features/settings/services/settings-service";
import { mergeGroups } from "@/lib/offline/outbox";
import { answer, DELETED_ON_DEVICE, keptOnDevice } from "@/lib/offline/save";
import { useSessionStore } from "@/stores/session-store";

export const settingsKeys = {
  preferences: ["settings", "preferences"] as const,
  sessions: (page: number) => ["settings", "sessions", page] as const,
};

/** The signed-in user changed: the header and menus read it from the session. */
function setUser(user: UserProfile) {
  const session = useSessionStore.getState().session;
  if (session) useSessionStore.getState().setSession({ ...session, user });
}

export const preferencesQuery = () =>
  queryOptions({
    queryKey: settingsKeys.preferences,
    queryFn: settingsService.preferences,
    staleTime: 5 * 60 * 1000,
  });

export function usePreferences() {
  return useQuery(preferencesQuery());
}

/** Turning the feed on, or a new link: preferences refetch for its status. */
export function useCreateCalendarFeed() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: settingsService.createCalendarFeed,
    onSuccess: () => client.invalidateQueries({ queryKey: settingsKeys.preferences }),
  });
}

export function useDisableCalendarFeed() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: settingsService.disableCalendarFeed,
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: settingsKeys.preferences });
      toast.success("Calendar feed turned off.");
    },
  });
}

/** Null when it was kept on this device: the page shows it as saved until it syncs. */
export function useUpdatePreferences() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (values: UpdatePreferencesValues) => {
      const current = client.getQueryData<UserPreferences>(settingsKeys.preferences);
      const saved = answer(await settingsService.updatePreferences(values));
      const shown =
        saved ?? (current && (mergeGroups({ ...current }, values) as unknown as UserPreferences));
      if (shown) client.setQueryData(settingsKeys.preferences, shown);
      return saved;
    },
    onSuccess: (saved) => void keptOnDevice(saved),
  });
}

/** Forms show their errors inline. */
export const useUpdateProfile = () =>
  useMutation({
    mutationFn: async (values: { name?: string }) => {
      const saved = answer(await settingsService.updateProfile(values));
      const user = useSessionStore.getState().session?.user;
      // Kept on this device: shown with the new name until it syncs.
      if (saved) setUser(saved);
      else if (user) setUser({ ...user, ...values });
      return saved;
    },
    onSuccess: (user) => {
      if (keptOnDevice(user)) return;
      toast.success("Profile saved.");
    },
    onError: () => {},
  });

export const useRequestEmailChange = () =>
  useMutation({ mutationFn: settingsService.requestEmailChange, onError: () => {} });

export const useConfirmEmailChange = () =>
  useMutation({
    mutationFn: settingsService.confirmEmailChange,
    onSuccess: (user) => {
      setUser(user);
      toast.success(`You now sign in with ${user.email}.`);
    },
    onError: () => {},
  });

export const useUploadAvatar = () =>
  useMutation({
    mutationFn: (file: File) => settingsService.uploadAvatar(file),
    onSuccess: (user) => {
      setUser(user);
      toast.success("Photo updated.");
    },
  });

export const useRemoveAvatar = () =>
  useMutation({
    mutationFn: async () => answer(await settingsService.removeAvatar()),
    onSuccess: (user) => {
      if (keptOnDevice(user, DELETED_ON_DEVICE)) return;
      setUser(user);
      toast.success("Photo removed.");
    },
  });

export const useChangePassword = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: settingsService.changePassword,
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["settings", "sessions"] });
      toast.success("Password changed. Your other devices are signed out.");
    },
    onError: () => {},
  });
};

export function useSessions(page: number) {
  return useQuery({
    queryKey: settingsKeys.sessions(page),
    queryFn: () => settingsService.sessions({ page, pageSize: 10 }),
    placeholderData: (previous) => previous,
  });
}

export const useRevokeSession = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => settingsService.revokeSession(id),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["settings", "sessions"] });
      toast.success("Device signed out.");
    },
  });
};

export const useRevokeOthers = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: settingsService.revokeOthers,
    onSuccess: async ({ signedOut }) => {
      await client.invalidateQueries({ queryKey: ["settings", "sessions"] });
      toast.success(
        signedOut
          ? `${signedOut} device${signedOut === 1 ? "" : "s"} signed out.`
          : "No other devices were signed in.",
      );
    },
  });
};

/** Gone for good: the session ends here too. */
export const useDeleteAccount = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: settingsService.deleteAccount,
    onSuccess: async () => {
      await dropBrowserPush();
      useSessionStore.getState().clearSession();
      client.clear();
    },
    onError: () => {},
  });
};
