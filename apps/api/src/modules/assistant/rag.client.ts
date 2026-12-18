import { type AssistantSource, splitServerSentEvents } from "@automate/shared";
import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import type { Env } from "@/config/env.validation";

export const ASSISTANT_NOT_SET_UP = "The manual assistant isn't set up on this server.";
export const ASSISTANT_UNAVAILABLE = "Couldn't reach the manual assistant. Try again in a minute.";
/** The RAG service's reply when the passages don't hold the answer (its prompt contract). */
export const RAG_NO_ANSWER = "I don't know based on the provided documents.";
const EXCERPT_MAX = 600;
const TOP_K = 5;

type RagSource = {
  citation: number;
  content: string;
  pageNumber: number | null;
  section: string | null;
};

/** The part of the RAG service's `POST /v1/rag/query` answer that is read. */
export type RagQueryResponse = { answer: string; sources: RagSource[] };

export type RagAnswer = { answer: string; answered: boolean; sources: AssistantSource[] };

/** What `stream` yields: the passages first, then the answer piece by piece. */
export type RagStreamEvent =
  { event: "sources"; sources: AssistantSource[] } | { event: "token"; text: string };

export const isAnswered = (answer: string) => {
  const text = answer.trim();
  return text !== "" && !text.startsWith(RAG_NO_ANSWER);
};

export const toSources = (sources: RagSource[]): AssistantSource[] =>
  sources.map((source) => ({
    citation: source.citation,
    page: source.pageNumber,
    section: source.section,
    excerpt:
      source.content.length > EXCERPT_MAX
        ? `${source.content.slice(0, EXCERPT_MAX).trimEnd()}…`
        : source.content,
  }));

export function toRagAnswer(body: RagQueryResponse): RagAnswer {
  const answer = body.answer.trim();
  return { answer, answered: isAnswered(answer), sources: toSources(body.sources) };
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
    const response = await this.request("/v1/rag/query", documentId, question);
    try {
      return toRagAnswer((await response.json()) as RagQueryResponse);
    } catch (error) {
      this.fail(`Assistant query failed: ${(error as Error).name}`);
    }
  }

  /**
   * The answer as the RAG service writes it. Failures before the first event throw (503); later
   * ones throw from the iteration. `signal` stops it (the user went away).
   */
  async stream(
    documentId: string,
    question: string,
    signal: AbortSignal,
  ): Promise<AsyncGenerator<RagStreamEvent>> {
    const response = await this.request("/v1/rag/query/stream", documentId, question, signal);
    if (!response.body) this.fail("Assistant stream had no body");
    return this.events(response.body);
  }

  private async *events(body: ReadableStream<Uint8Array>): AsyncGenerator<RagStreamEvent> {
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      for await (const chunk of body) {
        const { events, rest } = splitServerSentEvents(
          buffer + decoder.decode(chunk, { stream: true }),
        );
        buffer = rest;
        for (const { event, data } of events) {
          if (event === "sources") {
            yield { event, sources: toSources((data as { sources: RagSource[] }).sources) };
          } else if (event === "token") {
            yield { event, text: (data as { text: string }).text };
          } else if (event === "error") {
            this.fail(
              `Assistant stream failed with ${(data as { statusCode?: number }).statusCode}`,
            );
          }
        }
      }
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      this.fail(`Assistant stream failed: ${(error as Error).name}`);
    }
  }

  private async request(
    path: string,
    documentId: string,
    question: string,
    signal?: AbortSignal,
  ): Promise<Response> {
    const base = this.config.get("RAG_API_URL", { infer: true });
    if (!base) throw new ServiceUnavailableException(ASSISTANT_NOT_SET_UP);
    const key = this.config.get("RAG_API_KEY", { infer: true });
    const timeout = AbortSignal.timeout(this.config.get("RAG_TIMEOUT_MS", { infer: true }));
    let response: Response;
    try {
      response = await fetch(new URL(path, base), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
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
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
    } catch (error) {
      this.fail(`Assistant query failed: ${(error as Error).name}`);
    }
    if (!response.ok) this.fail(`Assistant query failed with HTTP ${response.status}`);
    return response;
  }

  private fail(log: string): never {
    this.logger.warn(log);
    throw new ServiceUnavailableException(ASSISTANT_UNAVAILABLE);
  }
}
