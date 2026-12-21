import {
  type AssistantExchange,
  type AssistantHistoryQuery,
  type AssistantQuestionValues,
  type AssistantSource,
  type AssistantStatus,
  splitServerSentEvents,
} from "@automate/shared";

import { apiClient, request, requestPage } from "@/lib/api-client";
import { ApiError } from "@/lib/api-error";

const assistant = (vehicleId: string) => `/vehicles/${vehicleId}/assistant`;
/** An LLM writes each answer: a slow server model can take a couple of minutes. */
const ASK_TIMEOUT_MS = 180_000;

/** What has arrived of a streamed answer. */
export type AnswerSoFar = { sources: AssistantSource[]; answer: string };

/** Reads the server-sent events received so far (AssistantStreamEvent). */
export function readAnswerStream(text: string) {
  const read = {
    sources: [] as AssistantSource[],
    answer: "",
    done: null as AssistantExchange | null,
    error: null as string | null,
  };
  for (const { event, data } of splitServerSentEvents(text).events) {
    if (event === "sources") read.sources = (data as { sources: AssistantSource[] }).sources;
    else if (event === "token") read.answer += (data as { text: string }).text;
    else if (event === "done") read.done = data as AssistantExchange;
    else if (event === "error") read.error = (data as { message: string }).message;
  }
  return read;
}

/** Questions about the vehicle, answered from its owner's manual. Server-only: needs the connection. */
export const assistantService = {
  status: (vehicleId: string) => request<AssistantStatus>({ url: assistant(vehicleId) }),
  /** Newest first. */
  history: (vehicleId: string, params: AssistantHistoryQuery) =>
    requestPage<AssistantExchange>({ url: `${assistant(vehicleId)}/questions`, params }),
  clearHistory: (vehicleId: string) =>
    request<void>({ method: "DELETE", url: `${assistant(vehicleId)}/questions` }),
  /**
   * Asks, and reports the answer while it's written (through the API client, so sign-in and its
   * refresh still apply). Resolves with the exchange as saved in the history.
   */
  ask: async (
    vehicleId: string,
    values: AssistantQuestionValues,
    onProgress: (soFar: AnswerSoFar) => void,
  ): Promise<AssistantExchange> => {
    const response = await apiClient.request<string>({
      method: "POST",
      url: `${assistant(vehicleId)}/questions/stream`,
      data: values,
      timeout: ASK_TIMEOUT_MS,
      headers: { Accept: "text/event-stream" },
      onDownloadProgress: (progress) => {
        const text = (progress.event as { target?: XMLHttpRequest } | undefined)?.target
          ?.responseText;
        if (text) onProgress(readAnswerStream(text));
      },
    });
    const read = readAnswerStream(String(response.data));
    if (read.error) throw new ApiError(read.error);
    if (!read.done) throw new ApiError("The answer stopped part-way. Try again.");
    return read.done;
  },
};
