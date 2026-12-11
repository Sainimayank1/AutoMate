import type { Trip } from "@automate/shared";
import { cleanup, screen } from "@testing-library/react";
import { openDB } from "idb";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { env } from "@/lib/env";
import { startOfflineSupport } from "@/lib/offline/offline-support";
import { queryClient } from "@/lib/query-client";
import { useConnectivityStore } from "@/stores/connectivity-store";
import { useSessionStore } from "@/stores/session-store";
import { fail, mockApi, okPage, testUser, testVehicle } from "@/test/mock-api";
import { renderApp } from "@/test/render-app";

/** Offline reads end to end (offline.md §5): kept pages open offline, others say so. */

const victoris = testVehicle();
const trip = (id: string, destination: string): Trip => ({
  id,
  vehicleId: victoris.id,
  method: "DISTANCE",
  category: { id: "0190d4a2-0000-7000-8000-0000000c0001", key: "PERSONAL", name: "Personal" },
  title: null,
  date: "2026-11-25",
  endDate: null,
  startTime: null,
  endTime: null,
  startKm: null,
  endKm: null,
  distanceKm: "12.5",
  durationMinutes: null,
  origin: "Gurugram",
  destination,
  notes: null,
  originPoint: null,
  destinationPoint: null,
  stops: [],
  route: null,
  actualCost: null,
  plan: null,
  createdAt: "2026-11-25T05:00:00.000Z",
  updatedAt: "2026-11-25T05:00:00.000Z",
});

const accountDatabases = async () =>
  (await indexedDB.databases()).filter((db) => db.name?.startsWith("automate-offline:"));

/** The keys kept in the account's database (opened like the app does, in case it's just gone). */
async function kept() {
  if (!(await accountDatabases()).length) return [];
  const db = await openDB(`automate-offline:${testUser.id}`, 1, {
    upgrade: (database) => database.createObjectStore("queries"),
  });
  const keys = await db.getAllKeys("queries");
  db.close();
  return keys;
}

/** Closes the app and opens it again without a connection, the session carried on offline. */
function reopenOffline(path: string) {
  cleanup();
  queryClient.clear();
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  useConnectivityStore.setState({ status: "offline" });
  useSessionStore.getState().setOffline(testUser);
  mockApi("offline");
  return renderApp(path);
}

beforeAll(() => {
  env.VITE_OFFLINE = "true";
  startOfflineSupport();
});

beforeEach(() => {
  useSessionStore.getState().setSession({ user: testUser, accessToken: "t", persistent: true });
});

afterEach(async () => {
  vi.restoreAllMocks();
  useConnectivityStore.setState({ status: "online" });
  useSessionStore.getState().clearSession();
  await vi.waitFor(async () => expect(await accountDatabases()).toEqual([]));
});

describe("offline reads", () => {
  it("opens a page seen before with its data, and says how old it is", async () => {
    mockApi((config) => (config.url === "/vehicles" ? okPage([victoris]) : "offline"));
    renderApp("/garage");
    expect(await screen.findByText("Victoris")).toBeInTheDocument();
    await vi.waitFor(async () =>
      expect(await kept()).toContainEqual(expect.stringContaining('"vehicles","list"')),
    );

    reopenOffline("/garage");
    expect(await screen.findByText("Victoris")).toBeInTheDocument();
    expect(screen.getByText(/^Offline · updated /)).toBeInTheDocument();
  });

  it("says a page never opened isn't available offline", async () => {
    reopenOffline("/garage");
    expect(await screen.findByText("Not available offline")).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load your garage")).not.toBeInTheDocument();
  });

  it("never calls a record deleted when it just can't be loaded", async () => {
    reopenOffline("/trips/01a2b3c4-0000-7000-8000-000000000001");
    expect(await screen.findByText("Not available offline")).toBeInTheDocument();
    expect(screen.queryByText("Trip not found")).not.toBeInTheDocument();
  });

  it("still says so when the server has no such record", async () => {
    mockApi(fail(404, "NOT_FOUND", "Trip not found"));
    renderApp("/trips/01a2b3c4-0000-7000-8000-000000000001");
    expect(await screen.findByText("Trip not found")).toBeInTheDocument();
  });

  it("prepares the core screens after sign-in, once a day", async () => {
    const calls = mockApi((config) => {
      if (config.url === "/vehicles") return okPage(config.params?.archived ? [] : [victoris]);
      if (config.url === `/vehicles/${victoris.id}/fuel-entries`) return okPage([]);
      return fail(404, "NOT_FOUND", "Not mocked in this test");
    });
    renderApp("/garage");
    // Fill-ups aren't on the garage page: only the warm-up asks for them.
    await vi.waitFor(() =>
      expect(calls.map((call) => call.url)).toContain(`/vehicles/${victoris.id}/fuel-entries`),
    );
    await vi.waitFor(async () =>
      expect(await kept()).toContainEqual(expect.stringContaining('"fuel","' + victoris.id)),
    );

    cleanup();
    calls.length = 0;
    renderApp("/garage");
    expect(await screen.findByText("Victoris")).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(calls.map((call) => call.url)).not.toContain(`/vehicles/${victoris.id}/fuel-entries`);
  });

  it("filters a list offline from the warm-up's full copy, even with a search never made", async () => {
    const trips = [
      trip("0190d4a2-0000-7000-8000-0000000d0001", "Jaipur"),
      trip("0190d4a2-0000-7000-8000-0000000d0002", "Sector 29 market"),
    ];
    mockApi((config) => {
      if (config.url === "/vehicles") return okPage(config.params?.archived ? [] : [victoris]);
      if (config.url === "/trips") return okPage(trips);
      return fail(404, "NOT_FOUND", "Not mocked in this test");
    });
    renderApp("/garage");
    expect(await screen.findByText("Victoris")).toBeInTheDocument();
    await vi.waitFor(async () =>
      expect(await kept()).toContainEqual(expect.stringContaining('"offline-copy","trips"')),
    );

    reopenOffline("/trips/history?q=sector");
    expect(await screen.findAllByText(/Sector 29 market/)).not.toHaveLength(0);
    expect(screen.queryByText(/Jaipur/)).not.toBeInTheDocument();
    expect(screen.getByText(/^Offline · updated /)).toBeInTheDocument();
  });
});
