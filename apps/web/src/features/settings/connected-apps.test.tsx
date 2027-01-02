import type { AuthorizationPreview, ConnectedApp } from "@automate/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { InternalAxiosRequestConfig } from "axios";
import { beforeEach, expect, it, vi } from "vitest";

import { useSessionStore } from "@/stores/session-store";
import { fail, mockApi, type MockReply, ok, okPage, testUser } from "@/test/mock-api";
import { renderApp } from "@/test/render-app";
import { leaveTo } from "@/utils/leave-to";

vi.mock("@/utils/leave-to", () => ({ leaveTo: vi.fn() }));

const claude: ConnectedApp = {
  id: "0190d4a2-0000-4000-8000-00000000c001",
  name: "Claude",
  kind: "APP",
  scopes: ["automate.vehicles.read", "automate.fuel.write"],
  createdAt: "2026-12-01T04:00:00.000Z",
  lastUsedAt: null,
  expiresAt: "2027-01-01T04:00:00.000Z",
};
const serverUrl = "https://automate.example.com/api/v1/mcp";
const ASK =
  "/connect-app?response_type=code&client_id=0190d4a2-0000-4000-8000-00000000c002&redirect_uri=https%3A%2F%2Fclaude.ai%2Fcb&state=s1";
const preview: AuthorizationPreview = {
  appName: "Claude",
  redirectHost: "claude.ai",
  scopes: [
    "automate.vehicles.read",
    "automate.fuel.read",
    "automate.fuel.write",
    "automate.documents.files",
  ],
  cancelUrl: "https://claude.ai/cb?error=access_denied",
};

const sent: { key: string; body: unknown }[] = [];
function api(routes: Record<string, () => MockReply>) {
  return mockApi((config: InternalAxiosRequestConfig) => {
    const key = `${(config.method ?? "get").toUpperCase()} ${config.url}`;
    sent.push({
      key,
      body: typeof config.data === "string" ? JSON.parse(config.data) : config.data,
    });
    return routes[key]?.() ?? fail(404, "NOT_FOUND", "Not found");
  });
}
const bodyOf = (key: string) => sent.find((call) => call.key === key)?.body;

beforeEach(() => {
  sent.length = 0;
  vi.mocked(leaveTo).mockClear();
  useSessionStore.getState().setSession({ user: testUser, accessToken: "t" });
});

it("asks before letting an app in, with changing records off until ticked", async () => {
  api({
    "GET /vehicles": () => okPage([]),
    "POST /connected-apps/authorizations/preview": () => ok(preview),
    "POST /connected-apps/authorizations": () =>
      ok({ redirectUrl: "https://claude.ai/cb?code=c&state=s1" }),
  });
  renderApp(ASK);
  const user = userEvent.setup();

  expect(
    await screen.findByRole("heading", { name: "Let Claude use your AutoMate?" }),
  ).toBeInTheDocument();
  expect(screen.getByText("claude.ai")).toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: "See fill-ups and mileage" })).toBeChecked();
  const write = screen.getByRole("checkbox", { name: "Add, change and delete fill-ups" });
  expect(write).not.toBeChecked();
  expect(screen.getByRole("checkbox", { name: "Open document files" })).not.toBeChecked();
  expect(leaveTo).not.toHaveBeenCalled();

  await user.click(screen.getByRole("checkbox", { name: "See fill-ups and mileage" }));
  await user.click(write);
  await user.click(screen.getByRole("button", { name: "Allow access" }));
  await waitFor(() => expect(leaveTo).toHaveBeenCalledWith("https://claude.ai/cb?code=c&state=s1"));
  expect(bodyOf("POST /connected-apps/authorizations")).toMatchObject({
    request: { state: "s1", redirect_uri: "https://claude.ai/cb" },
    scopes: ["automate.vehicles.read", "automate.fuel.write"],
  });
});

it("tells the app when the user says no", async () => {
  api({
    "GET /vehicles": () => okPage([]),
    "POST /connected-apps/authorizations/preview": () => ok(preview),
  });
  renderApp(ASK);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Cancel" }));
  expect(leaveTo).toHaveBeenCalledWith(preview.cancelUrl);
  expect(sent.some((call) => call.key === "POST /connected-apps/authorizations")).toBe(false);
});

it("refuses a request that isn't complete", async () => {
  api({
    "GET /vehicles": () => okPage([]),
    "POST /connected-apps/authorizations/preview": () =>
      fail(400, "VALIDATION_ERROR", "Validation failed"),
  });
  renderApp("/connect-app");
  expect(await screen.findByText("This app can't be connected")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Allow access" })).not.toBeInTheDocument();
});

it("lists what has access and removes it after a confirmation", async () => {
  let apps = [claude];
  api({
    "GET /vehicles": () => okPage([]),
    "GET /connected-apps/config": () => ok({ enabled: true, serverUrl }),
    "GET /connected-apps": () => okPage(apps),
    [`DELETE /connected-apps/${claude.id}`]: () => {
      apps = [];
      return ok(null);
    },
  });
  renderApp("/settings/apps");
  const user = userEvent.setup();
  expect(await screen.findByText(serverUrl)).toBeInTheDocument();
  expect(screen.getByText(/Not used yet/)).toBeInTheDocument();
  expect(screen.getByText("2 permissions, can make changes")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Remove Claude" }));
  await user.click(
    within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove access" }),
  );
  expect(await screen.findByText("Nothing is connected")).toBeInTheDocument();
});

it("makes a service credential and shows its secret once", async () => {
  api({
    "GET /vehicles": () => okPage([]),
    "GET /connected-apps/config": () => ok({ enabled: true, serverUrl }),
    "GET /connected-apps": () => okPage([]),
    "POST /connected-apps/credentials": () =>
      ok({ ...claude, name: "Home server", kind: "SERVICE", clientSecret: "s3cret" }),
  });
  renderApp("/settings/apps");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Create credential" }));
  const dialog = await screen.findByRole("dialog");
  await user.click(within(dialog).getByRole("button", { name: "Create credential" }));
  expect(within(dialog).getByText("Enter a name")).toBeInTheDocument();
  expect(within(dialog).getByText("Choose at least one permission")).toBeInTheDocument();

  await user.type(within(dialog).getByRole("textbox", { name: "Name" }), "Home server");
  await user.click(within(dialog).getByRole("checkbox", { name: "See trips and trip plans" }));
  await user.click(within(dialog).getByRole("button", { name: "Create credential" }));
  expect(await within(dialog).findByRole("textbox", { name: "Client secret" })).toHaveValue(
    "s3cret",
  );
  expect(bodyOf("POST /connected-apps/credentials")).toEqual({
    name: "Home server",
    scopes: ["automate.trips.read"],
    expiresInDays: 90,
  });
  await user.click(within(dialog).getByRole("button", { name: "Done" }));
  expect(screen.queryByDisplayValue("s3cret")).not.toBeInTheDocument();
});

it("says so when connecting apps is turned off", async () => {
  api({
    "GET /vehicles": () => okPage([]),
    "GET /connected-apps/config": () => ok({ enabled: false, serverUrl }),
    "GET /connected-apps": () => okPage([claude]),
  });
  renderApp("/settings/apps");
  expect(await screen.findByText(/turned off on this server/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Remove Claude" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Create credential" })).not.toBeInTheDocument();
});
