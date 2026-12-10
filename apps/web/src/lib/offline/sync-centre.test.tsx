import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { InternalAxiosRequestConfig } from "axios";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FiguresAsOf } from "@/components/common/figures-as-of";
import { InstallHint } from "@/components/common/install-hint";
import { env } from "@/lib/env";
import { outboxFor, waitingElsewhere } from "@/lib/offline/outbox";
import { saveCreate } from "@/lib/offline/save";
import { syncNow } from "@/lib/offline/sync-engine";
import { useConnectivityStore } from "@/stores/connectivity-store";
import { useSessionStore } from "@/stores/session-store";
import { syncHeadline, type SyncState, useSyncStore } from "@/stores/sync-store";
import { fail, mockApi, type MockReply, ok, okPage, testSession, testUser } from "@/test/mock-api";
import { renderApp } from "@/test/render-app";

type Routes = Record<string, (config: InternalAxiosRequestConfig) => MockReply>;
function api(routes: Routes) {
  return mockApi((config) => {
    const key = `${(config.method ?? "get").toUpperCase()} ${config.url}`;
    return (
      routes[key]?.(config) ??
      (key === "GET /vehicles" ? okPage([]) : fail(404, "NOT_FOUND", "Not found"))
    );
  });
}
/** A body as a form builds it (not a literal, which TypeScript checks against the bare shape). */
const values = <T extends object>(fields: T): T => fields;
const expense = (label: string) =>
  saveCreate(
    { entity: "expense", url: "/expenses", label },
    values({ id: crypto.randomUUID(), amount: "500" }),
  );

let userId: string;
const idle: SyncState = {
  waiting: 0,
  blocked: 0,
  failed: 0,
  conflict: 0,
  syncing: false,
  paused: null,
  lastSyncedAt: null,
};

/** A new "Keep me signed in" account with offline support on. */
beforeEach(() => {
  env.VITE_OFFLINE = "true";
  userId = crypto.randomUUID();
  useSessionStore.getState().setSession({ ...testSession(), user: { ...testUser, id: userId } });
  useConnectivityStore.setState({ status: "online" });
  useSyncStore.setState(idle);
  // The connectivity probe gets no answer.
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
  );
});

afterEach(() => {
  env.VITE_OFFLINE = undefined;
  vi.unstubAllGlobals();
});

describe("what the header says", () => {
  it("puts what needs the person first, then the connection, then what's on its way", () => {
    const say = (state: Partial<SyncState>, connection: "online" | "offline" = "online") =>
      syncHeadline({ ...idle, ...state }, connection)?.label ?? null;
    expect(say({})).toBeNull();
    expect(say({ waiting: 2 })).toBe("2 waiting");
    expect(say({ waiting: 2, syncing: true })).toBe("Syncing");
    expect(say({ waiting: 2 }, "offline")).toBe("Offline · 2 waiting");
    expect(say({}, "offline")).toBe("Offline");
    expect(say({ failed: 1, conflict: 1, blocked: 3 }, "offline")).toBe("2 to review");
    expect(say({ failed: 1, paused: "update" })).toBe("Update to sync");
    expect(say({ waiting: 1, paused: "sign-in" })).toBe("Sign in to sync");
  });
});

describe("the Sync centre", () => {
  it("lists what's waiting and what synced, and syncs now from the header's link", async () => {
    // One expense synced already, one saved since without an answer.
    mockApi("offline");
    await expense("FASTag top-up");
    api({ "POST /expenses": () => ok({}, 201) });
    await syncNow();
    mockApi("offline");
    await expense("Car wash");

    let posted = 0;
    api({ "POST /expenses": () => (posted++, ok({}, 201)) });
    const router = renderApp("/dashboard");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("link", { name: "1 waiting" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/settings/sync"));

    expect(await screen.findByRole("heading", { name: "Sync centre" })).toBeInTheDocument();
    expect(await screen.findByText("1 change waiting to sync.")).toBeInTheDocument();
    const waiting = within(screen.getByRole("region", { name: "Waiting to sync" }));
    expect(waiting.getByText("Car wash")).toBeInTheDocument();
    const recent = within(screen.getByRole("region", { name: "Recently synced" }));
    expect(recent.getByText("FASTag top-up")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Sync now" }));
    expect(await screen.findByText("Everything is synced")).toBeInTheDocument();
    expect(posted).toBe(1);
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "Waiting to sync" })).toBeNull(),
    );
    expect(within(screen.getByRole("region", { name: "Recently synced" })).getByText("Car wash"));
    expect(screen.queryByRole("link", { name: /waiting/ })).toBeNull();
  });

  it("offline, waits for the connection, and mentions another account's changes", async () => {
    const other = await outboxFor(crypto.randomUUID());
    await other.add({
      entity: "expense",
      entityId: crypto.randomUUID(),
      kind: "create",
      method: "POST",
      url: "/expenses",
      body: {},
      label: "Someone else's",
    });
    // No answer at all: any answer would prove the API reachable.
    mockApi("offline");
    useConnectivityStore.setState({ status: "offline" });
    renderApp("/settings/sync");

    expect(await screen.findByRole("link", { name: "Offline" })).toBeInTheDocument();
    expect(await screen.findByText(/Another account has changes waiting/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sync now" })).toBeDisabled();
    expect(screen.queryByText("Someone else's")).toBeNull();
  });
});

it("counts the other accounts with changes waiting here, not this one's or empty queues", async () => {
  const change = {
    entity: "expense",
    entityId: crypto.randomUUID(),
    kind: "create" as const,
    method: "POST" as const,
    url: "/expenses",
    body: {},
    label: "Car wash",
  };
  const before = await waitingElsewhere(userId);
  await (await outboxFor(userId)).add(change);
  await outboxFor(crypto.randomUUID()); // signed in once, nothing left
  expect(await waitingElsewhere(userId)).toBe(before);
  await (await outboxFor(crypto.randomUUID())).add(change);
  expect(await waitingElsewhere(userId)).toBe(before + 1);
});

it("the server's figures say they're from before the changes on this device", async () => {
  const at = Date.parse("2026-12-10T08:00:00.000Z");
  const { rerender } = render(
    <MemoryRouter>
      <FiguresAsOf updatedAt={at} />
    </MemoryRouter>,
  );
  expect(screen.queryByRole("status")).toBeNull();
  useSyncStore.setState({ waiting: 1, failed: 1 });
  rerender(
    <MemoryRouter>
      <FiguresAsOf updatedAt={at} />
    </MemoryRouter>,
  );
  await waitFor(() =>
    expect(screen.getByRole("status")).toHaveTextContent(
      /^As of .+, before 2 changes saved on this device\. See what's waiting$/,
    ),
  );
  expect(screen.getByRole("link", { name: "See what's waiting" })).toHaveAttribute(
    "href",
    "/settings/sync",
  );
});

it("tells iPhone users once to add AutoMate to the home screen, until they dismiss it", async () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1",
  );
  const user = userEvent.setup();
  const { unmount } = render(<InstallHint />);
  expect(screen.getByText("Add AutoMate to your home screen")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(screen.queryByText("Add AutoMate to your home screen")).toBeNull();
  unmount();
  render(<InstallHint />);
  expect(screen.queryByText("Add AutoMate to your home screen")).toBeNull();
  localStorage.clear();
  vi.restoreAllMocks();
});
