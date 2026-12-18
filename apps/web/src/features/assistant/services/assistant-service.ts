import type { AssistantAnswer, AssistantQuestionValues, AssistantStatus } from "@automate/shared";

import { request } from "@/lib/api-client";

const assistant = (vehicleId: string) => `/vehicles/${vehicleId}/assistant`;
/** An LLM writes each answer: a slow server model can take a couple of minutes. */
const ASK_TIMEOUT_MS = 180_000;

/** Questions about the vehicle, answered from its owner's manual. Server-only: needs the connection. */
export const assistantService = {
  status: (vehicleId: string) => request<AssistantStatus>({ url: assistant(vehicleId) }),
  ask: (vehicleId: string, values: AssistantQuestionValues) =>
    request<AssistantAnswer>({
      method: "POST",
      url: `${assistant(vehicleId)}/questions`,
      data: values,
      timeout: ASK_TIMEOUT_MS,
    }),
};
