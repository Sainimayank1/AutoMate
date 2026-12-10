import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { type ApiError, isRetryableError, normalizeApiError } from "@/lib/api-error";
import type { OfflineAnswer } from "@/lib/offline/local-lists";
import { useConnectivityStore } from "@/stores/connectivity-store";

declare module "@tanstack/react-query" {
  interface Register {
    // All query/mutation functions go through apiClient, which only rejects with ApiError.
    defaultError: ApiError;
    /** `offline`: a list view's answer from its full copy (lib/offline/local-lists.ts). */
    queryMeta: { offline?: OfflineAnswer };
  }
}

/** Two more tries for failures that might pass on a second go (no response, rate limits, 5xx). */
export const shouldRetryQuery = (failureCount: number, error: ApiError) =>
  failureCount < 2 && isRetryableError(error);

export function createQueryClient() {
  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        // First-load failures render an in-page ErrorState; only toast when stale data is already on
        // screen. Offline, the page says it shows saved data instead (offline.md §5).
        const online = useConnectivityStore.getState().status === "online";
        if (query.state.data !== undefined && online) toast.error(normalizeApiError(error).message);
      },
    }),
    mutationCache: new MutationCache({
      onError: (error, _variables, _onMutateResult, mutation) => {
        // A mutation with its own onError (e.g. mapping field errors onto a form) handles it itself.
        if (!mutation.options.onError) toast.error(normalizeApiError(error).message);
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        gcTime: 5 * 60_000,
        retry: shouldRetryQuery,
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
      },
      mutations: {
        // Writes are not idempotent; never replay them automatically.
        retry: false,
      },
    },
  });
}

export const queryClient = createQueryClient();
