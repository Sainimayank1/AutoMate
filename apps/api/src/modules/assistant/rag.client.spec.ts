import { splitServerSentEvents } from "@automate/shared";
import { ServiceUnavailableException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Env } from "@/config/env.validation";

import { ASSISTANT_NOT_SET_UP, RAG_NO_ANSWER, RagClient, toRagAnswer } from "./rag.client";

const DOCUMENT_ID = "0193f0a4-7b1c-7d2e-8f3a-4b5c6d7e8f90";
const config = (values: Partial<Env>) =>
  ({ get: (key: keyof Env) => values[key] }) as unknown as ConfigService<Env, true>;
const settings = {
  RAG_API_URL: "https://rag.example.test",
  RAG_API_KEY: "rk_test",
  RAG_MANUALS_COLLECTION: "manuals",
  RAG_TIMEOUT_MS: 5000,
};
const source = { citation: 1, content: "Tank capacity: 45 L", pageNumber: 636, section: "Specs" };

describe("toRagAnswer", () => {
  it("maps passages and shortens long ones", () => {
    const long = { ...source, content: "x".repeat(700) };
    const answer = toRagAnswer({ answer: " 45 L [1]. ", sources: [source, long] });
    expect(answer).toMatchObject({ answer: "45 L [1].", answered: true });
    expect(answer.sources[0]).toEqual({
      citation: 1,
      page: 636,
      section: "Specs",
      excerpt: "Tank capacity: 45 L",
    });
    expect(answer.sources[1]?.excerpt).toHaveLength(601);
  });

  it("knows when the manual doesn't cover the question", () => {
    expect(toRagAnswer({ answer: RAG_NO_ANSWER, sources: [] }).answered).toBe(false);
  });
});

describe("RagClient", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is off without a URL and refuses to ask", async () => {
    const client = new RagClient(config({}));
    expect(client.configured).toBe(false);
    await expect(client.ask(DOCUMENT_ID, "Fuel tank?")).rejects.toThrow(ASSISTANT_NOT_SET_UP);
  });

  it("searches only the vehicle's manual, with the key", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ answer: "45 L [1].", sources: [source] })));
    vi.stubGlobal("fetch", fetch);

    const client = new RagClient(config(settings));
    await expect(client.ask(DOCUMENT_ID, "Fuel tank?")).resolves.toMatchObject({ answered: true });
    const [url, init] = fetch.mock.calls[0] as [URL, RequestInit];
    expect(url.href).toBe("https://rag.example.test/v1/rag/query");
    expect((init.headers as Record<string, string>)["x-api-key"]).toBe("rk_test");
    expect(JSON.parse(init.body as string)).toMatchObject({
      collections: ["manuals"],
      documentIds: [DOCUMENT_ID],
      query: "Fuel tank?",
    });
  });

  it("answers 503 when the service fails or doesn't answer", async () => {
    const client = new RagClient(config(settings));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 502 })));
    await expect(client.ask(DOCUMENT_ID, "Fuel tank?")).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("t", "TimeoutError")));
    await expect(client.ask(DOCUMENT_ID, "Fuel tank?")).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});

describe("splitServerSentEvents", () => {
  it("returns whole events and keeps an unfinished one", () => {
    const { events, rest } = splitServerSentEvents(
      'event: token\ndata: {"text":"45"}\n\nevent: token\r\ndata: {"text":" L"}\r\n\nevent: do',
    );
    expect(events).toEqual([
      { event: "token", data: { text: "45" } },
      { event: "token", data: { text: " L" } },
    ]);
    expect(rest).toBe("event: do");
  });
});

describe("RagClient.stream", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** A response whose body arrives in these pieces, split anywhere. */
  const streamed = (...pieces: string[]) =>
    new Response(
      new ReadableStream({
        start(controller) {
          for (const piece of pieces) controller.enqueue(new TextEncoder().encode(piece));
          controller.close();
        },
      }),
    );

  it("yields the passages, then the answer piece by piece", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        streamed(
          `event: sources\ndata: ${JSON.stringify({ promptVersion: "v1", sources: [source] })}\n\nevent: tok`,
          'en\ndata: {"text":"45"}\n\nevent: token\ndata: {"text":" L [1]."}\n\n',
          'event: done\ndata: {"model":"m"}\n\n',
        ),
      );
    vi.stubGlobal("fetch", fetch);
    const client = new RagClient(config(settings));

    const events = [];
    for await (const event of await client.stream(
      DOCUMENT_ID,
      "Fuel tank?",
      new AbortController().signal,
    )) {
      events.push(event);
    }
    expect(events).toEqual([
      { event: "sources", sources: [expect.objectContaining({ citation: 1, page: 636 })] },
      { event: "token", text: "45" },
      { event: "token", text: " L [1]." },
    ]);
    expect((fetch.mock.calls[0] as [URL])[0].href).toBe(
      "https://rag.example.test/v1/rag/query/stream",
    );
  });

  it("fails with 503 when the service reports an error part-way", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          streamed(
            'event: token\ndata: {"text":"45"}\n\nevent: error\ndata: {"statusCode":503}\n\n',
          ),
        ),
    );
    const client = new RagClient(config(settings));
    const events = await client.stream(DOCUMENT_ID, "Fuel tank?", new AbortController().signal);
    await expect(async () => {
      for await (const _ of events) void _;
    }).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
