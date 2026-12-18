import type {
  AssistantExchange,
  AssistantStatus,
  AssistantStreamEvent,
  VehicleManual,
} from "@automate/shared";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { useSessionStore } from "@/stores/session-store";
import { useActiveVehicleStore } from "@/stores/vehicle-store";
import { fail, mockApi, ok, okPage, testUser, testVehicle } from "@/test/mock-api";
import { renderApp } from "@/test/render-app";

import { readAnswerStream } from "./services/assistant-service";

const victoris = testVehicle();
const manual: VehicleManual = {
  id: "0193f0a4-0000-7000-8000-00000000m001",
  title: "Maruti Suzuki Victoris owner's manual",
  make: "Maruti Suzuki",
  model: "victoris",
  yearFrom: 2025,
  yearTo: null,
};
const source = { citation: 1, page: 636, section: "Specifications", excerpt: "Fuel tank: 45 L" };
const exchange = (question: string, answer: string, id = "1"): AssistantExchange => ({
  id: `0193f0a4-0000-7000-8000-00000000e00${id}`,
  question,
  answer,
  answered: true,
  sources: [source],
  createdAt: "2026-12-18T10:00:00.000Z",
});
const assistantUrl = `/vehicles/${victoris.id}/assistant`;

const sse = (...events: AssistantStreamEvent[]) =>
  events.map(({ event, data }) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join("");

/** The API with this history; a stream answers with `answer` and adds it to the history. */
function api(
  status: AssistantStatus,
  { saved = [] as AssistantExchange[], stream = (): string | "fail" => "" } = {},
) {
  let history = [...saved];
  return mockApi((config) => {
    const route = `${config.method?.toUpperCase()} ${config.url}`;
    if (config.url === "/vehicles") return okPage([victoris]);
    if (route === `GET ${assistantUrl}`) return ok(status);
    if (route === `GET ${assistantUrl}/questions`) return okPage(history);
    if (route === `DELETE ${assistantUrl}/questions`) {
      history = [];
      return { status: 204, data: "" };
    }
    if (route === `POST ${assistantUrl}/questions/stream`) {
      const body = stream();
      if (body === "fail") return fail(503, "SERVICE_UNAVAILABLE", "Down");
      const done = readAnswerStream(body).done;
      if (done) history = [done, ...history];
      return { status: 200, data: body };
    }
    return fail(404, "NOT_FOUND", "Not found");
  });
}

beforeEach(() => {
  useSessionStore.getState().setSession({ user: testUser, accessToken: "t" });
  useActiveVehicleStore.setState({ activeVehicleId: null });
});

describe("readAnswerStream", () => {
  it("adds up the pieces and ignores an event still arriving", () => {
    const text = sse(
      { event: "sources", data: { sources: [source], manual } },
      { event: "token", data: { text: "45" } },
      { event: "token", data: { text: " L [1]." } },
    );
    expect(readAnswerStream(`${text}event: done\ndata: {"id`)).toEqual({
      sources: [source],
      answer: "45 L [1].",
      done: null,
      error: null,
    });
  });
});

describe("assistant", () => {
  it("streams an answer with the pages it used, then keeps it in the history", async () => {
    const user = userEvent.setup();
    const saved = exchange("How big is the fuel tank?", "The fuel tank holds 45 L [1].", "2");
    const calls = api(
      { configured: true, manual },
      {
        stream: () =>
          sse(
            { event: "sources", data: { sources: [source], manual } },
            { event: "token", data: { text: "The fuel tank holds" } },
            { event: "token", data: { text: " 45 L [1]." } },
            { event: "done", data: saved },
          ),
      },
    );
    renderApp("/assistant");

    expect(
      await screen.findByRole("heading", { name: "Maruti Suzuki Victoris owner's manual" }),
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Ask about your/), "How big is the fuel tank?");
    await user.click(screen.getByRole("button", { name: "Ask" }));

    const answers = await screen.findByRole("region", { name: "Questions and answers" });
    expect(await within(answers).findByText("The fuel tank holds 45 L [1].")).toBeInTheDocument();
    expect(within(answers).getByText("AI answer")).toBeInTheDocument();
    await user.click(within(answers).getByRole("button", { name: /\[1\] Page 636/ }));
    expect(within(answers).getByText("Fuel tank: 45 L")).toBeInTheDocument();
    const asked = calls.find((call) => call.url === `${assistantUrl}/questions/stream`);
    expect(JSON.parse(asked?.data as string)).toEqual({ question: "How big is the fuel tank?" });
    // Shown once: from the history, not also as the streamed copy.
    expect(await screen.findByRole("button", { name: /Clear history/ })).toBeInTheDocument();
    expect(within(answers).getAllByText("How big is the fuel tank?")).toHaveLength(1);
  });

  it("shows the history, and clears it after asking", async () => {
    const user = userEvent.setup();
    api(
      { configured: true, manual },
      {
        saved: [
          {
            ...exchange("Which engine oil should I use?", "SAE 0W-16 [1]."),
            sources: [source, { ...source, citation: 2, page: 539 }],
          },
        ],
      },
    );
    renderApp("/assistant");

    expect(await screen.findByText("SAE 0W-16 [1].")).toBeInTheDocument();
    // Only the pages the answer cites.
    expect(screen.getByRole("button", { name: /\[1\] Page 636/ })).toBeVisible();
    expect(screen.queryByRole("button", { name: /\[2\] Page 539/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "How big is the fuel tank?" })).toBeNull();
    await user.click(screen.getByRole("button", { name: /Clear history/ }));
    const dialog = await screen.findByRole("alertdialog", { name: "Clear this car's questions?" });
    await user.click(within(dialog).getByRole("button", { name: "Clear history" }));

    expect(await screen.findByRole("button", { name: "How big is the fuel tank?" })).toBeVisible();
    expect(screen.queryByText("SAE 0W-16 [1].")).toBeNull();
  });

  it("says when the manual doesn't cover a question, and lets a failed one be retried", async () => {
    const user = userEvent.setup();
    let failing = true;
    api(
      { configured: true, manual },
      {
        stream: () =>
          failing
            ? "fail"
            : sse(
                { event: "sources", data: { sources: [], manual } },
                { event: "token", data: { text: "I don't know based on the provided documents." } },
                {
                  event: "done",
                  data: {
                    ...exchange("How big is the fuel tank?", "I don't know."),
                    answered: false,
                    sources: [],
                  },
                },
              ),
      },
    );
    renderApp("/assistant");

    await user.click(await screen.findByRole("button", { name: "How big is the fuel tank?" }));
    expect(
      await screen.findByText("Couldn't reach the manual assistant. Try again in a minute."),
    ).toBeInTheDocument();
    failing = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/The manual doesn't seem to cover this/)).toBeInTheDocument();
  });

  it("shows an error sent part-way through the answer", async () => {
    const user = userEvent.setup();
    api(
      { configured: true, manual },
      {
        stream: () =>
          sse(
            { event: "token", data: { text: "The fuel" } },
            { event: "error", data: { message: "The answer stopped. Try again." } },
          ),
      },
    );
    renderApp("/assistant");

    await user.click(await screen.findByRole("button", { name: "How big is the fuel tank?" }));
    expect(await screen.findByText("The answer stopped. Try again.")).toBeInTheDocument();
  });

  it("explains a car without a manual", async () => {
    api({ configured: true, manual: null });
    renderApp("/assistant");
    expect(await screen.findByText("No owner's manual for this car yet")).toBeInTheDocument();
  });

  it("explains a server without the assistant", async () => {
    api({ configured: false, manual: null });
    renderApp("/assistant");
    expect(await screen.findByText("The assistant isn't set up")).toBeInTheDocument();
  });
});
