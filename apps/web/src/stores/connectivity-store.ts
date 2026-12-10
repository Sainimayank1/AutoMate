import { create } from "zustand";

import { env } from "@/lib/env";

/**
 * Whether the API answers, not just whether the device has a network: `navigator.onLine` is true
 * behind a captive portal, and the free API host takes over a minute to wake up.
 * - `online`: the last request (or probe) got an answer.
 * - `offline`: the browser reports no network.
 * - `unreachable`: there is a network but the API didn't answer; it's probed with backoff.
 */
export type Connectivity = "online" | "offline" | "unreachable";

type ConnectivityState = {
  status: Connectivity;
  /** Any HTTP answer from the API, even an error, proves it's reachable. */
  answered: () => void;
  /** No response, a timeout or a gateway error (502–504). */
  noAnswer: () => void;
};

/** Long enough for the API host to wake up; the free tier took 70–101 s in testing. */
const PROBE_TIMEOUT_MS = 30_000;
const PROBE_BACKOFF_MS = [5_000, 15_000, 30_000, 60_000];

let watching = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let attempt = 0;

const browserOnline = () => typeof navigator === "undefined" || navigator.onLine;

export const useConnectivityStore = create<ConnectivityState>()((set, get) => ({
  status: browserOnline() ? "online" : "offline",
  answered: () => {
    stopProbing();
    if (get().status !== "online") set({ status: "online" });
  },
  noAnswer: () => {
    const status = browserOnline() ? "unreachable" : "offline";
    if (get().status !== status) set({ status });
    // Offline: the browser's `online` event starts the probe; nothing to ask until then.
    if (status === "unreachable") probeLater();
  },
}));

function stopProbing() {
  if (timer) clearTimeout(timer);
  timer = null;
  attempt = 0;
}

function probeLater() {
  if (!watching || timer) return;
  timer = setTimeout(probe, PROBE_BACKOFF_MS[Math.min(attempt, PROBE_BACKOFF_MS.length - 1)]);
}

/** Asks the API's liveness check (no database work) whether it answers. */
async function probe() {
  timer = null;
  attempt += 1;
  try {
    const response = await fetch(`${env.VITE_API_BASE_URL}/health/live`, {
      cache: "no-store",
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    if (response.ok) return useConnectivityStore.getState().answered();
  } catch {
    // No answer yet.
  }
  useConnectivityStore.getState().noAnswer();
}

/**
 * Follows the browser's network events and the app coming back into view, and probes the API
 * while it doesn't answer. Started once, only when offline support is on.
 */
export function watchConnectivity() {
  if (watching) return;
  watching = true;
  const { noAnswer } = useConnectivityStore.getState();
  window.addEventListener("offline", () => {
    stopProbing();
    noAnswer();
  });
  window.addEventListener("online", () => {
    stopProbing();
    void probe();
  });
  document.addEventListener("visibilitychange", () => {
    if (
      document.visibilityState === "visible" &&
      useConnectivityStore.getState().status !== "online"
    ) {
      stopProbing();
      void probe();
    }
  });
}
