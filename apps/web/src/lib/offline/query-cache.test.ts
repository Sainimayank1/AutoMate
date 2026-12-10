import { MutationObserver, onlineManager, type QueryKey } from "@tanstack/react-query";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api-error";
import { answerFrom, offlineCopyQuery } from "@/lib/offline/local-lists";
import {
  configureOfflineQueries,
  forgetQueries,
  keepQueriesFor,
  keptOffline,
} from "@/lib/offline/query-cache";
import { createQueryClient } from "@/lib/query-client";
import { useConnectivityStore } from "@/stores/connectivity-store";

const client = createQueryClient();
const noAnswer = () => new ApiError("Network Error", { status: null });
const garage = ["vehicles", "list", { archived: false }] as const;
const cars = [{ id: "v1", make: "Maruti Suzuki" }];

/** What a page reloaded offline gets for `key`: the kept copy, or nothing. */
async function afterReloadOffline(key: QueryKey) {
  client.clear();
  useConnectivityStore.setState({ status: "offline" });
  try {
    return await client.fetchQuery({ queryKey: key, queryFn: () => Promise.reject(noAnswer()) });
  } catch {
    return undefined;
  } finally {
    useConnectivityStore.setState({ status: "online" });
  }
}

const accountDatabases = async () =>
  (await indexedDB.databases()).map((db) => db.name).filter((name) => name?.includes(":"));

beforeAll(() => {
  configureOfflineQueries(client);
  client.mount(); // as QueryClientProvider does: it keeps TanStack listening for connectivity
});

afterEach(async () => {
  useConnectivityStore.setState({ status: "online" });
  client.clear();
  await forgetQueries(client);
});

describe("what may be kept on the device", () => {
  it.each([
    [["vehicles", "list", { archived: false }]],
    [["fuel", "v1", "list", {}]],
    [["expenses", "summary", "v1"]],
    [["maintenance", "v1", "record", "r1"]],
    [["settings", "preferences"]],
  ])("keeps %j", (key) => expect(keptOffline(key)).toBe(true));

  it.each([
    [["search", "jaipur"]],
    [["geocode", 26.9, 75.8]],
    [["fuel-locations", {}]],
    [["settings", "sessions", 1]],
    [["documents", "link", "d1", "f1"]],
    [["attachment-link", "a1"]],
    [["push", "config"]],
    [["vehicle-transfers", "incoming"]],
    [["diagnostics", "dtc-library"]],
  ])("never keeps %j", (key) => expect(keptOffline(key)).toBe(false));
});

describe("kept queries", () => {
  it("opens without a connection with what the account fetched before", async () => {
    keepQueriesFor(client, "u1");
    await client.fetchQuery({ queryKey: garage, queryFn: () => cars });
    await vi.waitFor(async () => expect(await afterReloadOffline(garage)).toEqual(cars));
  });

  it("keeps nothing that isn't listed", async () => {
    keepQueriesFor(client, "u1");
    await client.fetchQuery({ queryKey: ["search", "victoris"], queryFn: () => cars });
    await client.fetchQuery({ queryKey: garage, queryFn: () => cars });
    await vi.waitFor(async () => expect(await afterReloadOffline(garage)).toEqual(cars));
    expect(await afterReloadOffline(["search", "victoris"])).toBeUndefined();
  });

  it("keeps a write's answer put straight into the cache", async () => {
    keepQueriesFor(client, "u1");
    client.setQueryData(["vehicles", "detail", "v1"], cars[0]);
    await vi.waitFor(async () =>
      expect(await afterReloadOffline(["vehicles", "detail", "v1"])).toEqual(cars[0]),
    );
  });

  it("keeps one account per device", async () => {
    keepQueriesFor(client, "u1");
    await client.fetchQuery({ queryKey: garage, queryFn: () => cars });
    await vi.waitFor(async () => expect(await afterReloadOffline(garage)).toEqual(cars));

    keepQueriesFor(client, "u2");
    expect(await afterReloadOffline(garage)).toBeUndefined();
    await vi.waitFor(async () => expect(await accountDatabases()).toEqual(["automate-offline:u2"]));
  });

  it("deletes everything when the session ends, even an answer that arrives after", async () => {
    keepQueriesFor(client, "u1");
    let answer!: (value: typeof cars) => void;
    const late = client.fetchQuery({
      queryKey: garage,
      queryFn: () => new Promise<typeof cars>((resolve) => (answer = resolve)),
    });
    await vi.waitFor(() => expect(answer).toBeDefined());

    await forgetQueries(client);
    answer(cars);
    await late;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await accountDatabases()).toEqual([]);
  });
});

describe("kept copies and the server", () => {
  it("asks the server after showing a kept copy, however fresh, as a reload always did", async () => {
    keepQueriesFor(client, "u1");
    await client.fetchQuery({ queryKey: garage, queryFn: () => cars });
    await vi.waitFor(async () => expect(await afterReloadOffline(garage)).toEqual(cars));

    client.clear();
    const renamed = [{ ...cars[0]!, make: "Maruti" }];
    const queryFn = vi.fn(() => Promise.resolve(renamed));
    expect(await client.fetchQuery({ queryKey: garage, queryFn })).toEqual(cars);
    await vi.waitFor(() => expect(client.getQueryData(garage)).toEqual(renamed));
    expect(queryFn).toHaveBeenCalledTimes(1);
  });

  it("offline, keeps what's on screen instead of failing, and refreshes once back", async () => {
    keepQueriesFor(client, "u1");
    client.setQueryData(garage, cars);
    useConnectivityStore.setState({ status: "offline" });
    const renamed = [{ ...cars[0]!, make: "Maruti" }];
    const refresh = client.fetchQuery({ queryKey: garage, queryFn: () => renamed, staleTime: 0 });

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(client.getQueryState(garage)).toMatchObject({ status: "success", data: cars });
    useConnectivityStore.setState({ status: "online" });
    expect(await refresh).toEqual(renamed);
  });

  it("drops a copy the server says is gone, on screen and on the device", async () => {
    keepQueriesFor(client, "u1");
    const detail = ["vehicles", "detail", "v1"];
    await client.fetchQuery({ queryKey: detail, queryFn: () => cars[0] });
    await vi.waitFor(async () => expect(await afterReloadOffline(detail)).toEqual(cars[0]));
    client.setQueryData(detail, cars[0]);

    const gone = new ApiError("Vehicle not found", { status: 404 });
    await expect(
      client.fetchQuery({ queryKey: detail, queryFn: () => Promise.reject(gone), staleTime: 0 }),
    ).rejects.toThrow();
    await vi.waitFor(() =>
      expect(client.getQueryState(detail)).toMatchObject({ status: "error", data: undefined }),
    );
    expect(await afterReloadOffline(detail)).toBeUndefined();
  });
});

describe("filtering offline from a list's full copy", () => {
  type Trip = { id: string; title: string };
  const trips: Trip[] = [
    { id: "t1", title: "Jaipur" },
    { id: "t2", title: "Agra" },
    { id: "t3", title: "Jaipur again" },
  ];
  const copy = (total = trips.length) =>
    offlineCopyQuery(["trips"], ({ page, pageSize }) =>
      Promise.resolve({
        items: trips.slice((page - 1) * pageSize, page * pageSize),
        meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
      }),
    );
  const search = (text: string, total?: number) => ({
    queryKey: ["trips", "list", { search: text }],
    queryFn: () => Promise.reject(noAnswer()),
    meta: {
      offline: answerFrom(copy(total), (rows) => rows.filter((trip) => trip.title.includes(text))),
    },
  });

  it("answers a search never made online, dated like the copy", async () => {
    keepQueriesFor(client, "u1");
    const fetched = await client.fetchQuery({ ...copy(), staleTime: 0 });
    await vi.waitFor(async () => expect(await afterReloadOffline(copy().queryKey)).toBeTruthy());

    client.clear();
    useConnectivityStore.setState({ status: "offline" });
    const query = search("Jaipur");
    expect(await client.fetchQuery(query)).toEqual([trips[0], trips[2]]);
    await vi.waitFor(() =>
      expect(client.getQueryState(query.queryKey)?.dataUpdatedAt).toBe(fetched.fetchedAt),
    );
  });

  it("prefers what was kept for that very view", async () => {
    keepQueriesFor(client, "u1");
    await client.fetchQuery(copy());
    const seen = [{ id: "t9", title: "Jaipur, as the server said" }];
    await client.fetchQuery({ ...search("Jaipur"), queryFn: () => seen });
    await vi.waitFor(async () =>
      expect(await afterReloadOffline(search("Jaipur").queryKey)).toEqual(seen),
    );

    client.clear();
    useConnectivityStore.setState({ status: "offline" });
    expect(await client.fetchQuery(search("Jaipur"))).toEqual(seen);
  });

  it("says nothing from a copy cut short, or online", async () => {
    keepQueriesFor(client, "u1");
    await client.fetchQuery(copy(5000));
    useConnectivityStore.setState({ status: "offline" });
    await expect(client.fetchQuery(search("Agra", 5000))).rejects.toThrow("Network Error");

    useConnectivityStore.setState({ status: "online" });
    const queryFn = vi.fn(() => Promise.resolve([]));
    await client.fetchQuery({ ...search("Agra"), queryFn, retry: false });
    expect(queryFn).toHaveBeenCalledTimes(1);
  });
});

describe("queries and writes on a device that may be offline", () => {
  it("follows the connectivity store, not the browser", () => {
    useConnectivityStore.setState({ status: "unreachable" });
    expect(onlineManager.isOnline()).toBe(false);
    useConnectivityStore.setState({ status: "online" });
    expect(onlineManager.isOnline()).toBe(true);
  });

  it("fails at once without a connection instead of retrying", async () => {
    useConnectivityStore.setState({ status: "offline" });
    const queryFn = vi.fn(() => Promise.reject(noAnswer()));
    await expect(client.fetchQuery({ queryKey: ["fuel", "v9"], queryFn })).rejects.toThrow();
    expect(queryFn).toHaveBeenCalledTimes(1);
  });

  it("still retries online", async () => {
    const queryFn = vi.fn().mockRejectedValueOnce(noAnswer()).mockResolvedValueOnce(cars);
    await expect(
      client.fetchQuery({ queryKey: ["fuel", "v8"], queryFn, retryDelay: 0 }),
    ).resolves.toEqual(cars);
    expect(queryFn).toHaveBeenCalledTimes(2);
  });

  it("sends writes at once, as before, instead of holding them offline", async () => {
    useConnectivityStore.setState({ status: "offline" });
    const mutationFn = vi.fn(() => Promise.reject(noAnswer()));
    await expect(new MutationObserver(client, { mutationFn }).mutate()).rejects.toThrow();
    expect(mutationFn).toHaveBeenCalledTimes(1);
  });
});
