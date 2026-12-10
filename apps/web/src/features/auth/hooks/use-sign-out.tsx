import { useState } from "react";

import { UnsyncedSignOutDialog } from "@/features/auth/components/unsynced-sign-out-dialog";
import { useLogout } from "@/features/auth/hooks/use-auth";
import { unsynced, useSyncStore } from "@/stores/sync-store";

/**
 * Sign out, asking first when changes saved on this device haven't synced (offline.md §7): they
 * would wait for this account's next sign-in, so the person chooses to sync or delete them.
 * Returns what the button calls and the dialog to render beside it.
 */
export function useSignOut() {
  const logout = useLogout();
  const [open, setOpen] = useState(false);
  const signOut = () => (unsynced(useSyncStore.getState()) ? setOpen(true) : logout.mutate());
  const dialog = (
    <UnsyncedSignOutDialog open={open} onOpenChange={setOpen} logout={logout.mutateAsync} />
  );
  return { signOut, pending: logout.isPending, dialog };
}
