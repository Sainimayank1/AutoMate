import { useState } from "react";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { discardOutbox } from "@/lib/offline/outbox";
import { refreshCounts } from "@/lib/offline/save";
import { useSessionStore } from "@/stores/session-store";
import { unsynced, useSyncStore } from "@/stores/sync-store";

/**
 * To design: no Stitch screen yet ("Sign Out With Unsynced Changes — Desktop/Mobile"); interim
 * from the existing confirm dialog, with the copy from the offline assessment §9.9.
 */
export function UnsyncedSignOutDialog({
  open,
  onOpenChange,
  logout,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  logout: () => Promise<unknown>;
}) {
  const count = useSyncStore(
    (state) => state.waiting + state.blocked + state.failed + state.conflict,
  );
  const [busy, setBusy] = useState<"sync" | "delete" | null>(null);
  const [stuck, setStuck] = useState(false);

  const run = async (kind: "sync" | "delete", task: () => Promise<void>) => {
    setBusy(kind);
    try {
      await task();
    } catch {
      // A failed sign-out says so itself (useLogout's toast); the changes are still here.
    } finally {
      setBusy(null);
    }
  };

  const syncFirst = () =>
    run("sync", async () => {
      const { syncNow } = await import("@/lib/offline/sync-engine");
      await syncNow({ force: true });
      if (unsynced(useSyncStore.getState())) {
        setStuck(true);
        return;
      }
      await logout();
      onOpenChange(false);
    });

  const deleteAndSignOut = () =>
    run("delete", async () => {
      const userId = useSessionStore.getState().session?.user.id;
      // Signed out first: if the server can't be reached, nothing is deleted.
      await logout();
      if (userId) await discardOutbox(userId);
      await refreshCounts();
      onOpenChange(false);
    });

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        if (!next) setStuck(false);
        onOpenChange(next);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {count} {count === 1 ? "change hasn't" : "changes haven't"} synced
          </AlertDialogTitle>
          <AlertDialogDescription>
            {stuck
              ? "Some still couldn't sync. Check your connection and try again, or sign out and delete them."
              : `${count === 1 ? "It's" : "They're"} saved only on this device. Sync now to keep ${count === 1 ? "it" : "them"}, or sign out and delete ${count === 1 ? "it" : "them"}.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy !== null}>Cancel</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={busy !== null}
            onClick={() => void deleteAndSignOut()}
          >
            {busy === "delete" && <Spinner data-icon="inline-start" />}
            Sign out and delete {count === 1 ? "it" : "them"}
          </Button>
          <Button disabled={busy !== null} onClick={() => void syncFirst()}>
            {busy === "sync" && <Spinner data-icon="inline-start" />}
            Sync now
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
