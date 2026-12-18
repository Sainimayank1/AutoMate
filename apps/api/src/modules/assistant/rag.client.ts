import type { AssistantSource } from "@automate/shared";
import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import type { Env } from "@/config/env.validation";

export const ASSISTANT_NOT_SET_UP = "The manual assistant isn't set up on this server.";
export const ASSISTANT_UNAVAILABLE = "Couldn't reach the manual assistant. Try again in a minute.";
/** The RAG service's reply when the passages don't hold the answer (its prompt contract). */
export const RAG_NO_ANSWER = "I don't know based on the provided documents.";
const EXCERPT_MAX = 600;
const TOP_K = 5;

/** The part of the RAG service's `POST /v1/rag/query` answer that is read. */
export type RagQueryResponse = {
  answer: string;
  sources: {
    citation: number;
    content: string;
    pageNumber: number | null;
    section: string | null;
  }[];
};

export type RagAnswer = { answer: string; answered: boolean; sources: AssistantSource[] };

export function toRagAnswer(body: RagQueryResponse): RagAnswer {
  const answer = body.answer.trim();
  return {
    answer,
    answered: answer !== "" && !answer.startsWith(RAG_NO_ANSWER),
    sources: body.sources.map((source) => ({
      citation: source.citation,
      page: source.pageNumber,
      section: source.section,
      excerpt:
        source.content.length > EXCERPT_MAX
          ? `${source.content.slice(0, EXCERPT_MAX).trimEnd()}…`
          : source.content,
    })),
  };
}

/**
 * The RAG service (docs/architecture/assistant.md): searches one manual and has its LLM write the
 * answer. Server to server, with a query-only key that never reaches the browser. Questions can be
 * personal, so they're never logged; failures log the status only.
 */
@Injectable()
export class RagClient {
  private readonly logger = new Logger(RagClient.name);

  constructor(private readonly config: ConfigService<Env, true>) {}

  get configured(): boolean {
    return !!this.config.get("RAG_API_URL", { infer: true });
  }

  async ask(documentId: string, question: string): Promise<RagAnswer> {
    const base = this.config.get("RAG_API_URL", { infer: true });
    if (!base) throw new ServiceUnavailableException(ASSISTANT_NOT_SET_UP);
    const key = this.config.get("RAG_API_KEY", { infer: true });
    try {
      const response = await fetch(new URL("/v1/rag/query", base), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          ...(key ? { "x-api-key": key } : {}),
        },
        body: JSON.stringify({
          collections: [this.config.get("RAG_MANUALS_COLLECTION", { infer: true })],
          documentIds: [documentId],
          query: question,
          topK: TOP_K,
          // Keyword search finds exact terms (warning-light names, codes) that dense search misses.
          retrievalMode: "hybrid",
        }),
        signal: AbortSignal.timeout(this.config.get("RAG_TIMEOUT_MS", { infer: true })),
      });
      if (!response.ok) {
        this.logger.warn(`Assistant query failed with HTTP ${response.status}`);
        throw new ServiceUnavailableException(ASSISTANT_UNAVAILABLE);
      }
      return toRagAnswer((await response.json()) as RagQueryResponse);
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      this.logger.warn(`Assistant query failed: ${(error as Error).name}`);
      throw new ServiceUnavailableException(ASSISTANT_UNAVAILABLE);
    }
  }
}
