import { screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";

import { env } from "@/lib/env";
import { useSessionStore } from "@/stores/session-store";
import { fail, mockApi } from "@/test/mock-api";
import { renderApp } from "@/test/render-app";

// As on a first visit: nobody knows yet whether there is a session.
beforeEach(() => useSessionStore.setState({ status: "unknown", session: null }));
afterEach(() => {
  env.VITE_OPERATOR_NAME = undefined;
  env.VITE_CONTACT_EMAIL = undefined;
});

it.each([
  ["/terms", "Terms of Service"],
  ["/privacy", "Privacy Policy"],
])("%s opens for anyone, without waiting for the API", async (path, title) => {
  const calls = mockApi(fail(401, "UNAUTHORIZED", "Authentication required"));
  renderApp(path);
  expect(await screen.findByRole("heading", { level: 1, name: title })).toBeInTheDocument();
  expect(calls).toHaveLength(0);
});

it("names the operator and how to reach them when they're set", async () => {
  mockApi(fail(401, "UNAUTHORIZED", "Authentication required"));
  env.VITE_OPERATOR_NAME = "Example Motors";
  env.VITE_CONTACT_EMAIL = "privacy@example.in";
  renderApp("/privacy");
  expect(await screen.findByRole("link", { name: "privacy@example.in" })).toHaveAttribute(
    "href",
    "mailto:privacy@example.in",
  );
  expect(screen.getByText(/handled by Example Motors/)).toBeInTheDocument();
});
