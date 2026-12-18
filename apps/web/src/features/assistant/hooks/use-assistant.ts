import type { AssistantQuestionValues } from "@automate/shared";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { type AnswerSoFar, assistantService } from "../services/assistant-service";

const HISTORY_PAGE_SIZE = 20;

export const assistantKeys = {
  status: (vehicleId: string) => ["assistant", "vehicle", vehicleId, "status"] as const,
  history: (vehicleId: string) => ["assistant", "vehicle", vehicleId, "history"] as const,
};

export function useAssistantStatus(vehicleId: string) {
  return useQuery({
    queryKey: assistantKeys.status(vehicleId),
    queryFn: () => assistantService.status(vehicleId),
  });
}

/** The history, newest first, a page at a time: a conversation loads earlier pages on request. */
export function useAssistantHistory(vehicleId: string) {
  return useInfiniteQuery({
    queryKey: assistantKeys.history(vehicleId),
    queryFn: ({ pageParam }) =>
      assistantService.history(vehicleId, { page: pageParam, pageSize: HISTORY_PAGE_SIZE }),
    initialPageParam: 1,
    getNextPageParam: ({ meta }) => (meta.page < meta.totalPages ? meta.page + 1 : undefined),
  });
}

export function useAskAssistant(vehicleId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      onProgress,
      ...values
    }: AssistantQuestionValues & { onProgress: (soFar: AnswerSoFar) => void }) =>
      assistantService.ask(vehicleId, values, onProgress),
    // Waits for the history, so the new exchange is there before the streamed copy goes.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: assistantKeys.history(vehicleId) }),
  });
}

export function useClearAssistantHistory(vehicleId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => assistantService.clearHistory(vehicleId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: assistantKeys.history(vehicleId) }),
  });
}
