import { toast } from "sonner";

import { refreshSession } from "@/lib/api-client";
import { forgetAccounts, rememberAccount } from "@/lib/offline/accounts";
import { registerAppWorker } from "@/lib/offline/app-worker";
import { waitingElsewhere } from "@/lib/offline/outbox";
import { configureOfflineQueries, forgetQueries, keepQueriesFor } from "@/lib/offline/query-cache";
import { queryClient } from "@/lib/query-client";
import { useConnectivityStore, watchConnectivity } from "@/stores/connectivity-store";
import { useSessionStore } from "@/stores/session-store";

/**
 * The session rules of offline support (docs/architecture/offline.md §3). Started once, before the
 * first render, when VITE_OFFLINE is on.
 */
export function startOfflineSupport() {
  watchConnectivity();
  configureOfflineQueries(queryClient);
  // Queued changes are never deleted with the session: they sync when the account is back.
  // Loaded apart: the start-up chunk doesn't need it to draw the first page.
  void import("@/lib/offline/sync-engine").then(({ startSync }) => startSync());

  useSessionStore.subscribe((state, prev) => {
    if (state.session === prev.session && state.status === prev.status) return;
    const { status, session } = state;
    if (status === "authenticated" && session) {
      // Every session the server issues: keep it for offline use or not; forget any other account.
      void rememberAccount(session);
      if (prev.status === "anonymous") void tellOfOthers(session.user.id);
      if (session.persistent) {
        keepQueriesFor(queryClient, session.user.id);
        registerAppWorker();
        // A sign-in from the sign-in page, not a background refresh: a good moment to ask.
        if (prev.status === "anonymous") void keepStorage();
      } else {
        void forgetQueries(queryClient);
      }
    } else if (status === "offline" && session) {
      keepQueriesFor(queryClient, session.user.id);
      registerAppWorker();
    } else if (status === "anonymous" && prev.status !== "anonymous") {
      void forgetAccounts();
      void forgetQueries(queryClient);
    }
  });

  // The API answers again while the session went on offline: let the server confirm it.
  useConnectivityStore.subscribe((state, prev) => {
    const back = state.status === "online" && prev.status !== "online";
    if (back && useSessionStore.getState().status === "offline") void refreshSession();
  });
}

/** A sign-in on a shared device: another account's changes still wait here for that account. */
async function tellOfOthers(userId: string) {
  const others = await waitingElsewhere(userId).catch(() => 0);
  if (!others) return;
  toast(
    `${others === 1 ? "Another account has" : "Other accounts have"} changes waiting on this device. They'll sync when that account signs in here again.`,
    { duration: 10_000 },
  );
}

/** Asks the browser not to evict this site's storage under pressure; a refusal changes nothing. */
async function keepStorage() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch {
    // Not supported: storage stays "best effort".
  }
}
