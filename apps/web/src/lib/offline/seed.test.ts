import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it } from "vitest";

import { seedOffline } from "@/lib/offline/seed";
import { useConnectivityStore } from "@/stores/connectivity-store";

const client = new QueryClient();
const trip = { id: "t1", title: "Jaipur" };
client.setQueryData(
  ["trips", "list", { page: 1 }],
  { items: [trip], meta: {} },
  { updatedAt: 1000 },
);
client.setQueryData(["vehicles", "list", { archived: false }], [{ id: "v1" }]);

afterEach(() => useConnectivityStore.setState({ status: "online" }));

describe("seedOffline", () => {
  it("adds nothing online: the hooks' placeholders work as before", () => {
    expect(seedOffline(client, ["trips", "list"], "t1").initialData()).toBeUndefined();
  });

  it("offline, opens a record from a list page it was seen in, dated like that list", () => {
    useConnectivityStore.setState({ status: "unreachable" });
    const seed = seedOffline<typeof trip>(client, ["trips", "list"], "t1");
    expect(seed.initialData()).toEqual(trip);
    expect(seed.initialDataUpdatedAt()).toBe(1000);
  });

  it("reads lists kept whole as well as paged ones, and only the record asked for", () => {
    useConnectivityStore.setState({ status: "offline" });
    expect(seedOffline(client, ["vehicles", "list"], "v1").initialData()).toEqual({ id: "v1" });
    expect(seedOffline(client, ["trips", "list"], "t2").initialData()).toBeUndefined();
  });
});
