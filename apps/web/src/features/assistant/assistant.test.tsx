import type { AssistantAnswer, AssistantStatus, VehicleManual } from "@automate/shared";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { useSessionStore } from "@/stores/session-store";
import { useActiveVehicleStore } from "@/stores/vehicle-store";
import { fail, mockApi, ok, okPage, testUser, testVehicle } from "@/test/mock-api";
import { renderApp } from "@/test/render-app";

const victoris = testVehicle();
const manual: VehicleManual = {
  id: "0193f0a4-0000-7000-8000-00000000m001",
  title: "Maruti Suzuki Victoris owner's manual",
  make: "Maruti Suzuki",
  model: "victoris",
  yearFrom: 2025,
  yearTo: null,
};
const answer: AssistantAnswer = {
  answer: "The fuel tank holds 45 L [1].",
  answered: true,
  sources: [{ citation: 1, page: 636, section: "Specifications", excerpt: "Fuel tank: 45 L" }],
  manual,
};
const assistantUrl = `/vehicles/${victoris.id}/assistant`;

function api(status: AssistantStatus, ask = () => ok(answer)) {
  return mockApi((config) => {
    if (config.url === "/vehicles") return okPage([victoris]);
    if (config.url === assistantUrl) return ok(status);
    if (config.url === `${assistantUrl}/questions`) return ask();
    return fail(404, "NOT_FOUND", "Not found");
  });
}

beforeEach(() => {
  useSessionStore.getState().setSession({ user: testUser, accessToken: "t" });
  useActiveVehicleStore.setState({ activeVehicleId: null });
});

describe("assistant", () => {
  it("answers from the manual with the pages it used", async () => {
    const user = userEvent.setup();
    const calls = api({ configured: true, manual });
    renderApp("/assistant");

    expect(
      await screen.findByRole("heading", { name: "Maruti Suzuki Victoris owner's manual" }),
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Ask about your/), "How big is the fuel tank?");
    await user.click(screen.getByRole("button", { name: "Ask" }));

    const answers = await screen.findByRole("list", { name: "Questions and answers" });
    expect(await within(answers).findByText("The fuel tank holds 45 L [1].")).toBeInTheDocument();
    expect(within(answers).getByText("AI answer")).toBeInTheDocument();
    await user.click(within(answers).getByRole("button", { name: /\[1\] Page 636/ }));
    expect(within(answers).getByText("Fuel tank: 45 L")).toBeInTheDocument();
    const asked = calls.find((call) => call.url === `${assistantUrl}/questions`);
    expect(JSON.parse(asked?.data as string)).toEqual({ question: "How big is the fuel tank?" });
  });

  it("says when the manual doesn't cover a question, and lets a failed one be retried", async () => {
    const user = userEvent.setup();
    let failing = true;
    api({ configured: true, manual }, () =>
      failing
        ? fail(
            503,
            "SERVICE_UNAVAILABLE",
            "Couldn't reach the manual assistant. Try again in a minute.",
          )
        : ok({
            ...answer,
            answer: "I don't know based on the provided documents.",
            answered: false,
          }),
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
