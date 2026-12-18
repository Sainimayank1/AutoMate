import type { AssistantQuestionValues } from "@automate/shared";
import { useMutation, useQuery } from "@tanstack/react-query";

import { assistantService } from "../services/assistant-service";

export const assistantKeys = {
  status: (vehicleId: string) => ["assistant", "vehicle", vehicleId] as const,
};

export function useAssistantStatus(vehicleId: string) {
  return useQuery({
    queryKey: assistantKeys.status(vehicleId),
    queryFn: () => assistantService.status(vehicleId),
  });
}

export function useAskAssistant(vehicleId: string) {
  return useMutation({
    mutationFn: (values: AssistantQuestionValues) => assistantService.ask(vehicleId, values),
  });
}
