import {
  updateDocumentSchema,
  updateExpenseSchema,
  updateFuelEntrySchema,
  updateServiceRecordSchema,
  updateTripCostSchema,
  updateTripSchema,
  updateVehicleSchema,
} from "@automate/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { InternalAxiosRequestConfig } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { env } from "@/lib/env";
import { outboxFor } from "@/lib/offline/outbox";
import { editable, refreshCounts, saveCreate, saveDelete, saveEdit } from "@/lib/offline/save";
import { useConnectivityStore } from "@/stores/connectivity-store";
import { useSessionStore } from "@/stores/session-store";
import { useSyncStore } from "@/stores/sync-store";
import { useActiveVehicleStore } from "@/stores/vehicle-store";
import {
  fail,
  mockApi,
  type MockReply,
  ok,
  okPage,
  testSession,
  testUser,
  testVehicle,
} from "@/test/mock-api";
import { renderApp } from "@/test/render-app";

const victoris = testVehicle();
const expense = {
  id: "0190d4a2-0000-7000-8000-0000000000e1",
  title: "FASTag top-up",
  amount: "500.00",
  notes: null,
  updatedAt: "2026-12-09T10:00:00.000Z",
};

type Routes = Record<string, (config: InternalAxiosRequestConfig) => MockReply>;
function api(routes: Routes) {
  return mockApi((config) => {
    const key = `${(config.method ?? "get").toUpperCase()} ${config.url}`;
    return routes[key]?.(config) ?? fail(404, "NOT_FOUND", "Not found");
  });
}

let userId: string;
const queue = () => outboxFor(userId);

/** A new "Keep me signed in" account (its own queue) with offline support on. */
beforeEach(() => {
  env.VITE_OFFLINE = "true";
  userId = crypto.randomUUID();
  useSessionStore.getState().setSession({ ...testSession(), user: { ...testUser, id: userId } });
  useConnectivityStore.setState({ status: "online" });
  useSyncStore.setState({ paused: null, waiting: 0, failed: 0, conflict: 0, blocked: 0 });
  useActiveVehicleStore.setState({ activeVehicleId: null });
  // The connectivity probe uses fetch: it must never reach a real server from a test.
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
  );
});

afterEach(() => {
  env.VITE_OFFLINE = undefined;
  vi.unstubAllGlobals();
});

describe("saving a record that may wait on the device", () => {
  it("creates with an id made here, kept when the form made one", async () => {
    const calls = mockApi(ok({ id: "from-server" }, 201));
    const toll = { entity: "expense", url: "/expenses", label: "Toll" };
    const noId = { amount: "90" };
    await saveCreate(toll, noId);
    await saveCreate(toll, { ...noId, id: expense.id });
    const bodies = calls.map((call) => JSON.parse(String(call.data)) as { id: string });
    expect(bodies[0]!.id).toMatch(/^[\da-f-]{36}$/);
    expect(bodies[1]!.id).toBe(expense.id);
  });

  it("queues an edit with the version and fields it was made on, and a delete with the editable ones", async () => {
    mockApi("offline");
    const target = { entity: "expense", url: `/expenses/${expense.id}`, label: "FASTag top-up" };
    await saveEdit({ ...target, id: expense.id }, { amount: "550" }, expense);
    await saveDelete({ ...target, id: "0190d4a2-0000-7000-8000-0000000000e2" }, expense, [
      "title",
      "notes",
    ]);
    const [edit, remove] = await (await queue()).all();
    expect(edit).toMatchObject({
      kind: "update",
      method: "PATCH",
      body: { amount: "550" },
      base: { updatedAt: expense.updatedAt, fields: { amount: "500.00" } },
    });
    expect(remove).toMatchObject({
      kind: "delete",
      method: "DELETE",
      base: { updatedAt: expense.updatedAt, fields: { title: "FASTag top-up", notes: null } },
    });
  });

  it("knows the editable fields of every offline record, refined schemas included", () => {
    const fields = [
      updateFuelEntrySchema,
      updateExpenseSchema,
      updateServiceRecordSchema,
      updateTripSchema,
      updateTripCostSchema,
      updateVehicleSchema,
      updateDocumentSchema,
    ].map((schema) => editable(schema));
    for (const list of fields) expect(list.length).toBeGreaterThan(2);
    expect(fields[0]).toContain("quantity");
    expect(fields[1]).toContain("amount");
    expect(fields[5]).not.toContain("id");
  });
});

describe("signing out with changes that haven't synced", () => {
  /** One change waiting, then the account menu's "Sign out". */
  async function signOutWithOneWaiting(routes: Routes) {
    mockApi("offline");
    await saveEdit(
      { entity: "expense", url: `/expenses/${expense.id}`, label: "FASTag top-up", id: expense.id },
      { amount: "550" },
      expense,
    );
    await refreshCounts();
    const calls = api({ "GET /vehicles": () => okPage([victoris]), ...routes });
    renderApp("/garage");
    const user = userEvent.setup();
    const header = within(await screen.findByRole("banner"));
    await user.click(await header.findByRole("button", { name: "Account menu" }));
    await user.click(await screen.findByRole("menuitem", { name: "Sign out" }));
    const dialog = within(
      await screen.findByRole("alertdialog", { name: "1 change hasn't synced" }),
    );
    return { calls, user, dialog };
  }

  it("asks first; deleting them signs out, then deletes the account's queue", async () => {
    const { calls, user, dialog } = await signOutWithOneWaiting({
      "POST /auth/logout": () => ok(null),
    });
    expect(calls.some((call) => call.url === "/auth/logout")).toBe(false);

    await user.click(dialog.getByRole("button", { name: "Sign out and delete it" }));
    await waitFor(() => expect(useSessionStore.getState().session).toBeNull());
    await waitFor(async () => expect(await (await queue()).all()).toEqual([]));
    expect(useSyncStore.getState().waiting).toBe(0);
  });

  it("keeps them when signing out fails", async () => {
    const { user, dialog } = await signOutWithOneWaiting({ "POST /auth/logout": () => "offline" });
    await user.click(dialog.getByRole("button", { name: "Sign out and delete it" }));
    expect(await screen.findByText(/Couldn't sign you out/)).toBeInTheDocument();
    expect(useSessionStore.getState().session).not.toBeNull();
    expect(await (await queue()).all()).toHaveLength(1);
  });

  it("syncs them first, then signs out", async () => {
    const { calls, user, dialog } = await signOutWithOneWaiting({
      [`PATCH /expenses/${expense.id}`]: () => ok({ ...expense, amount: "550.00" }),
      "POST /auth/logout": () => ok(null),
    });
    await user.click(dialog.getByRole("button", { name: "Sync now" }));
    await waitFor(() => expect(useSessionStore.getState().session).toBeNull());
    const order = calls.map((call) => `${call.method?.toUpperCase()} ${call.url}`);
    expect(order.indexOf(`PATCH /expenses/${expense.id}`)).toBeLessThan(
      order.indexOf("POST /auth/logout"),
    );
  });
});

describe("quick actions offline", () => {
  it("keeps the forms that save on the device, and says which need a connection", async () => {
    api({ "GET /vehicles": () => okPage([victoris]) });
    renderApp("/garage");
    const user = userEvent.setup();
    await screen.findByRole("navigation", { name: "Mobile navigation" });
    useConnectivityStore.setState({ status: "offline" });

    const nav = within(screen.getByRole("navigation", { name: "Mobile navigation" }));
    await user.click(nav.getByRole("button", { name: "Add" }));
    const sheet = within(await screen.findByRole("dialog", { name: "Add" }));
    expect(sheet.getByRole("link", { name: "Fuel entry" })).toHaveAttribute("href", "/fuel/new");
    expect(sheet.queryByRole("link", { name: /Reminder/ })).toBeNull();
    expect(sheet.getByText("Needs a connection")).toBeInTheDocument();
  });
});
