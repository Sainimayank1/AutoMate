import { OBD_LIVE_PIDS } from "@automate/shared";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import { runLiveMonitor } from "../obd/live-monitor";
import type { PidReading } from "../obd/obd-client";
import { obdSession, useObdStore } from "./obd-store";

export type Sample = { at: number; value: number };

/** The detail chart's window, kept in memory only. */
export const HISTORY_MS = 120_000;
/** The rate shown is the replies over the last five seconds. */
const RATE_WINDOW_MS = 5_000;

type LiveState = {
  /** The connection these readings came from (its `readAt`): a new one starts clean. */
  connectionKey: string | null;
  running: boolean;
  /** Paused by the user (the pause while moving is the monitor's own). */
  paused: boolean;
  readings: Partial<Record<number, PidReading>>;
  history: Partial<Record<number, Sample[]>>;
  /** When each recent reply arrived, for the measured rate. */
  replies: number[];
  /** Sensors the user chose not to read, kept on this device. */
  hidden: number[];
  start: () => void;
  stop: () => void;
  setPaused: (paused: boolean) => void;
  setHidden: (hidden: number[]) => void;
};

let controller: AbortController | null = null;

/** Live readings: on this device only, never saved, gone with the connection. */
export const useLiveStore = create<LiveState>()(
  persist(
    (set, get) => ({
      connectionKey: null,
      running: false,
      paused: false,
      readings: {},
      history: {},
      replies: [],
      hidden: [],

      start() {
        const { connection } = useObdStore.getState();
        const elm = obdSession();
        if (controller || get().paused || connection.state !== "connected" || !elm) return;
        const { adapter } = connection;
        if (get().connectionKey !== adapter.readAt) {
          set({ connectionKey: adapter.readAt, readings: {}, history: {}, replies: [] });
        }
        const current = new AbortController();
        controller = current;
        set({ running: true });
        runLiveMonitor({
          elm,
          protocol: adapter.protocol,
          supported: adapter.supported,
          pids: OBD_LIVE_PIDS.map(({ pid }) => pid).filter((pid) => !get().hidden.includes(pid)),
          signal: current.signal,
          onReading: (pid, reading) => set((state) => withReading(state, pid, reading)),
        })
          // A lost link ends the session; the connection store reports it.
          .catch(() => undefined)
          .finally(() => {
            if (controller !== current) return;
            controller = null;
            set({ running: false });
          });
      },

      stop() {
        controller?.abort();
        controller = null;
        set({ running: false });
      },

      setPaused(paused) {
        set({ paused });
        if (paused) get().stop();
        else get().start();
      },

      setHidden(hidden) {
        set({ hidden });
        if (!controller) return;
        get().stop();
        get().start();
      },
    }),
    {
      name: "automate.diagnostics.live",
      partialize: (state) => ({ hidden: state.hidden }),
    },
  ),
);

function withReading(state: LiveState, pid: number, reading: PidReading): Partial<LiveState> {
  const replies = [...state.replies.filter((at) => at > reading.at - RATE_WINDOW_MS), reading.at];
  const readings = { ...state.readings, [pid]: reading };
  if (reading.state !== "valid") return { readings, replies };
  const samples = (state.history[pid] ?? []).filter(({ at }) => at > reading.at - HISTORY_MS);
  return {
    readings,
    replies,
    history: { ...state.history, [pid]: [...samples, { at: reading.at, value: reading.value }] },
  };
}

/** Replies per second over the recent window, or null before there are two. */
export function measuredRate(replies: number[]): number | null {
  const first = replies[0];
  const last = replies.at(-1);
  if (first === undefined || last === undefined || last === first) return null;
  return ((replies.length - 1) * 1000) / (last - first);
}
