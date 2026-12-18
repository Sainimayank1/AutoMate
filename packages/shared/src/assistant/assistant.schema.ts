import { z } from "zod";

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

/** `POST /vehicles/:vehicleId/assistant/questions` */
export interface AssistantAnswer {
  answer: string;
  /** False when the manual doesn't cover the question (the answer says so). */
  answered: boolean;
  sources: AssistantSource[];
  manual: VehicleManual;
}
