import {
  type DashboardLayout,
  DEFAULT_DASHBOARD_LAYOUT,
  normalizeDashboardLayout,
} from "@automate/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { dashboardService } from "@/features/dashboard/services/dashboard-service";
import { answer } from "@/lib/offline/save";

/** Not under `dashboardKeys.all`: fuel and expense writes don't change the layout. */
export const layoutKey = ["dashboard-layout"] as const;

/**
 * The signed-in user's dashboard layout. `ready` once it's known; if it can't load, the default
 * layout (the dashboard still works).
 */
export function useDashboardLayout() {
  const query = useQuery({
    queryKey: layoutKey,
    queryFn: dashboardService.layout,
    staleTime: Infinity,
    // An API older or newer than this app may list other sections: keep the ones this app has.
    select: normalizeDashboardLayout,
  });
  return {
    layout: query.data ?? DEFAULT_DASHBOARD_LAYOUT,
    ready: !query.isPending,
    /** The saved layout is known (not the fallback): only then can it be edited. */
    loaded: query.isSuccess,
  };
}

export type SaveStatus = "saved" | "saving" | "error";

/**
 * Edit mode (Stitch "Dashboard — Edit Mode"): the layout being arranged, shown at once, and each
 * change saved to the account as it's made (no Save button). One save at a time: changes made
 * while one is on its way go together in the next, so saves never overtake each other and the
 * last change wins. A failed save is kept for Retry; a newer change replaces it.
 */
export function useLayoutEditor(saved: DashboardLayout) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<DashboardLayout | null>(null);
  const [status, setStatus] = useState<SaveStatus>("saved");
  const [leaving, setLeaving] = useState(false);
  const sending = useRef(false);
  /** The newest layout not saved yet. */
  const unsaved = useRef<DashboardLayout | null>(null);
  /** Done was pressed while saving: leave once it's saved. */
  const leaveWhenSaved = useRef(false);

  const leave = () => {
    leaveWhenSaved.current = false;
    setLeaving(false);
    setDraft(null);
  };

  // Keeps going after the page unmounts, so a change made just before leaving still saves.
  const flush = async () => {
    if (sending.current) return;
    sending.current = true;
    while (unsaved.current) {
      const layout = unsaved.current;
      unsaved.current = null;
      setStatus("saving");
      try {
        // Kept on this device (offline): shown as saved until it syncs.
        queryClient.setQueryData(
          layoutKey,
          answer(await dashboardService.saveLayout(layout)) ?? layout,
        );
      } catch {
        if (unsaved.current) continue; // A newer change replaces the one that failed.
        unsaved.current = layout;
        sending.current = false;
        leaveWhenSaved.current = false;
        setLeaving(false);
        setStatus("error");
        return;
      }
    }
    sending.current = false;
    setStatus("saved");
    if (leaveWhenSaved.current) leave();
  };

  const change = (next: DashboardLayout) => {
    setDraft(next);
    unsaved.current = next;
    void flush();
  };

  // Closing the tab while a change is unsaved asks first (the browser's own prompt).
  const unsafe = draft !== null && status !== "saved";
  useEffect(() => {
    if (!unsafe) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsafe]);

  return {
    editing: draft !== null,
    /** The layout on screen: the one being arranged while editing. */
    layout: draft ?? saved,
    status,
    /** Done was pressed and the last change is still saving. */
    leaving,
    start: () => {
      setStatus("saved");
      setDraft(saved);
    },
    change,
    retry: () => void flush(),
    /** Done: leaves now, or once the change on its way has saved. Not after a failed save. */
    done: () => {
      if (status === "error") return;
      if (!sending.current) return leave();
      leaveWhenSaved.current = true;
      setLeaving(true);
    },
    /** Leaves without the unsaved change: back to the layout saved on the account. */
    discard: () => {
      unsaved.current = null;
      setStatus("saved");
      leave();
    },
  };
}
