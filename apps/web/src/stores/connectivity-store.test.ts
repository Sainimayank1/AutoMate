import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { useConnectivityStore, watchConnectivity } from "@/stores/connectivity-store";

const live = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const status = () => useConnectivityStore.getState().status;

beforeAll(() => watchConnectivity());

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", live);
});

afterEach(() => {
  useConnectivityStore.getState().answered(); // also stops a pending probe
  live.mockReset();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("connectivity", () => {
  it("marks the API unreachable when a request gets no answer, then probes until it answers", async () => {
    live.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    live.mockResolvedValueOnce(new Response(null, { status: 502 }));
    live.mockResolvedValueOnce(new Response("{}", { status: 200 }));

    useConnectivityStore.getState().noAnswer();
    expect(status()).toBe("unreachable");

    await vi.advanceTimersByTimeAsync(5_000);
    expect(live).toHaveBeenCalledTimes(1);
    expect(live.mock.calls[0]?.[0]).toBe("http://localhost:3000/api/v1/health/live");
    await vi.advanceTimersByTimeAsync(15_000);
    expect(status()).toBe("unreachable"); // the host's gateway answering isn't the API
    await vi.advanceTimersByTimeAsync(30_000);
    expect(live).toHaveBeenCalledTimes(3);
    expect(status()).toBe("online");
  });

  it("follows the browser going offline and asks the API once it's back", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    window.dispatchEvent(new Event("offline"));
    expect(status()).toBe("offline");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(live).not.toHaveBeenCalled(); // nothing to ask without a network

    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    live.mockResolvedValueOnce(new Response("{}", { status: 200 }));
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(0);
    expect(status()).toBe("online");
  });

  it("stops probing as soon as any request gets an answer", async () => {
    useConnectivityStore.getState().noAnswer();
    useConnectivityStore.getState().answered();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(live).not.toHaveBeenCalled();
    expect(status()).toBe("online");
  });
});
