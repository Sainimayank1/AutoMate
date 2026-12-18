import { z } from "zod";

import { paginationQuerySchema } from "../api/pagination.js";

/** Assistant contract (M9): questions answered from the vehicle's owner's manual. */

export const ASSISTANT_QUESTION_MAX = 500;

/** `POST /vehicles/:vehicleId/assistant/questions` (a body: questions can be personal). */
export const assistantQuestionSchema = z.object({
  question: z
    .string()
    .trim()
    .min(3, "Ask a question")
    .max(ASSISTANT_QUESTION_MAX, `Use ${ASSISTANT_QUESTION_MAX} characters or fewer`),
});

export type AssistantQuestionValues = z.output<typeof assistantQuestionSchema>;

/** `GET /vehicles/:vehicleId/assistant/questions`: the history, newest first. */
export const assistantHistoryQuerySchema = paginationQuerySchema;
export type AssistantHistoryQuery = z.output<typeof assistantHistoryQuerySchema>;

/** An owner's manual the assistant can answer from (shared by every owner of the model). */
export interface VehicleManual {
  id: string;
  title: string;
  make: string;
  model: string;
  /** Model years it covers; null means open-ended. */
  yearFrom: number | null;
  yearTo: number | null;
}

/** `GET /vehicles/:vehicleId/assistant` */
export interface AssistantStatus {
  /** False when the server has no assistant set up: nothing can be asked. */
  configured: boolean;
  /** The vehicle's manual, or null when there isn't one yet. */
  manual: VehicleManual | null;
}

/** A passage of the manual the answer was written from. */
export interface AssistantSource {
  /** The [n] the answer cites it by. */
  citation: number;
  page: number | null;
  section: string | null;
  excerpt: string;
}

/** A question and its answer, as kept in the vehicle's history (newest first). */
export interface AssistantExchange {
  id: string;
  question: string;
  answer: string;
  /** False when the manual doesn't cover the question (the answer says so). */
  answered: boolean;
  sources: AssistantSource[];
  createdAt: string;
}

/** `POST /vehicles/:vehicleId/assistant/questions`: the exchange, now in the history. */
export interface AssistantAnswer extends AssistantExchange {
  manual: VehicleManual;
}

/**
 * `POST /vehicles/:vehicleId/assistant/questions/stream` sends these server-sent events: `sources`
 * first, then `token` pieces of the answer, then `done` (saved to the history) or `error`.
 */
export type AssistantStreamEvent =
  | { event: "sources"; data: { sources: AssistantSource[]; manual: VehicleManual } }
  | { event: "token"; data: { text: string } }
  | { event: "done"; data: AssistantExchange }
  | { event: "error"; data: { message: string } };

/**
 * Complete server-sent events at the start of `text`, and what's left (an event still arriving).
 * Each event is `event: <name>` and `data: <JSON>` lines ended by a blank line.
 */
export function splitServerSentEvents(text: string): {
  events: { event: string; data: unknown }[];
  rest: string;
} {
  const blocks = text.replace(/\r\n/g, "\n").split("\n\n");
  const rest = blocks.pop() ?? "";
  const events = blocks.flatMap((block) => {
    let event = "message";
    const data: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
    }
    if (!data.length) return [];
    try {
      return [{ event, data: JSON.parse(data.join("\n")) as unknown }];
    } catch {
      return [];
    }
  });
  return { events, rest };
}
