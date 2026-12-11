import type {
  CalendarFeedLink,
  ChangeEmailValues,
  ChangePasswordValues,
  ConfirmEmailChangeValues,
  CreateAvatarUploadValues,
  DeleteAccountValues,
  PaginationQuery,
  SessionInfo,
  UpdatePreferencesValues,
  UpdateProfileValues,
  UploadSlot,
  UserPreferences,
  UserProfile,
  VerificationSent,
} from "@automate/shared";

import { request, requestPage } from "@/lib/api-client";
import { requestOrQueue, saveEdit } from "@/lib/offline/save";
import { shrinkImage } from "@/utils/image";

/** Settings (M11): profile, photo, preferences, password, devices, the account. */
export const settingsService = {
  /** The name waits on the device when the API doesn't answer (offline.md §8); the latest wins. */
  updateProfile: (values: UpdateProfileValues) =>
    saveEdit<UserProfile>(
      { entity: "profile", id: "me", url: "/users/me", label: "Profile name" },
      values,
    ),
  /** Sends a code to the new address; the email stays the same until it's confirmed. */
  requestEmailChange: (values: ChangeEmailValues) =>
    request<VerificationSent>({ method: "POST", url: "/users/me/email", data: values }),
  confirmEmailChange: (values: ConfirmEmailChangeValues) =>
    request<UserProfile>({ method: "POST", url: "/users/me/email/confirm", data: values }),
  /** Announce, PUT straight to storage, confirm: the new profile. */
  async uploadAvatar(original: File): Promise<UserProfile> {
    const file = await shrinkImage(original);
    const announced: CreateAvatarUploadValues = {
      contentType: file.type as CreateAvatarUploadValues["contentType"],
      size: file.size,
    };
    const slot = await request<UploadSlot>({
      method: "POST",
      url: "/users/me/avatar/uploads",
      data: announced,
    });
    const put = await fetch(slot.url, { method: "PUT", headers: slot.headers, body: file });
    if (!put.ok) throw new Error("The photo didn't upload. Try again.");
    return request<UserProfile>({
      method: "POST",
      url: `/users/me/avatar/uploads/${slot.fileId}/confirm`,
    });
  },
  /** Waits on the device too; removing it twice is done. */
  removeAvatar: () =>
    requestOrQueue<UserProfile>({
      entity: "profile",
      entityId: "me:avatar",
      kind: "delete",
      method: "DELETE",
      url: "/users/me/avatar",
      label: "Profile photo",
    }),
  preferences: () => request<UserPreferences>({ url: "/users/me/preferences" }),
  /** Waits on the device too; changes queued offline add up into one, and the latest wins. */
  updatePreferences: (values: UpdatePreferencesValues) =>
    requestOrQueue<UserPreferences>({
      entity: "preferences",
      entityId: "preferences",
      kind: "update",
      method: "PATCH",
      url: "/users/me/preferences",
      label: "Settings",
      body: values,
      mergeGroups: true,
    }),
  /** Turns the calendar feed on or replaces its link: the token is only in this answer. */
  createCalendarFeed: () =>
    request<CalendarFeedLink>({ method: "POST", url: "/users/me/calendar-feed" }),
  disableCalendarFeed: () => request<void>({ method: "DELETE", url: "/users/me/calendar-feed" }),
  changePassword: (values: ChangePasswordValues) =>
    request<void>({ method: "POST", url: "/auth/password", data: values }),
  sessions: (params: Partial<PaginationQuery>) =>
    requestPage<SessionInfo>({ url: "/auth/sessions", params }),
  revokeSession: (id: string) => request<void>({ method: "DELETE", url: `/auth/sessions/${id}` }),
  revokeOthers: () =>
    request<{ signedOut: number }>({ method: "POST", url: "/auth/sessions/revoke-others" }),
  deleteAccount: (values: DeleteAccountValues) =>
    request<void>({ method: "POST", url: "/users/me/delete", data: values }),
};
