import { type DashboardLayout, DEFAULT_DASHBOARD_LAYOUT } from "@automate/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { dashboardService } from "@/features/dashboard/services/dashboard-service";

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
  });
  return {
    layout: query.data ?? DEFAULT_DASHBOARD_LAYOUT,
    ready: !query.isPending,
    /** The saved layout is known (not the fallback): only then can it be edited. */
    loaded: query.isSuccess,
  };
}

export function useSaveDashboardLayout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: dashboardService.saveLayout,
    onSuccess: (layout) => queryClient.setQueryData(layoutKey, layout),
    // The edit bar shows the save status, so no toast on top of it.
    onError: () => {},
  });
}

export type SaveStatus = "saved" | "saving" | "error";

/**
 * Edit mode (Stitch "Dashboard — Edit Mode"): the layout being arranged, shown at once, and each
 * change saved to the account as it's made (no Save button). Leaving edit mode keeps what was saved.
 */
export function useLayoutEditor(saved: DashboardLayout) {
  const save = useSaveDashboardLayout();
  const [draft, setDraft] = useState<DashboardLayout | null>(null);
  const change = (next: DashboardLayout) => {
    setDraft(next);
    save.mutate(next);
  };
  return {
    editing: draft !== null,
    /** The layout on screen: the one being arranged while editing. */
    layout: draft ?? saved,
    start: () => setDraft(saved),
    stop: () => setDraft(null),
    change,
    retry: () => draft && save.mutate(draft),
    status: (save.isPending ? "saving" : save.isError ? "error" : "saved") as SaveStatus,
  };
}
