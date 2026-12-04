import { OBD_LIVE_PIDS, OBD_PID_SPEED } from "@automate/shared";

import type { Protocol } from "./elm-parse";
import type { Elm327 } from "./elm327";
import { type PidReading, readPid, type SupportedPids } from "./obd-client";

/** While the car moves only its speed is read, about once a second, until it stops. */
const MOVING_POLL_MS = 1_000;

export type LiveMonitorOptions = {
  elm: Elm327;
  protocol: Protocol;
  supported: SupportedPids;
  /** The PIDs to read. Unsupported ones are never requested; the speed always is, when supported. */
  pids: readonly number[];
  signal: AbortSignal;
  onReading: (pid: number, reading: PidReading) => void;
};

/**
 * Reads the chosen PIDs one at a time (the next after the previous reply, so the pace is the
 * adapter's), fast-changing ones every cycle and the rest every 3rd or 10th. Pauses everything but
 * the speed while the car reports a speed above 0. Ends when `signal` aborts; rejects when the
 * session ends (disconnect, lost link).
 */
export async function runLiveMonitor({
  elm,
  protocol,
  supported,
  pids,
  signal,
  onReading,
}: LiveMonitorOptions): Promise<void> {
  const definitions = OBD_LIVE_PIDS.filter(
    ({ pid }) => supported.has(pid) && (pids.includes(pid) || pid === OBD_PID_SPEED),
  );
  const speed = definitions.find(({ pid }) => pid === OBD_PID_SPEED);
  let moving = false;

  for (let cycle = 0; !signal.aborted; cycle++) {
    const due = moving && speed ? [speed] : definitions.filter(({ every }) => cycle % every === 0);
    for (const definition of due) {
      if (signal.aborted) return;
      const reading = await readPid(elm, protocol, definition);
      if (signal.aborted) return;
      onReading(definition.pid, reading);
      if (definition.pid !== OBD_PID_SPEED) continue;
      // An unreadable speed keeps the last answer: never resume on a guess.
      if (reading.state === "valid") moving = reading.value > 0;
      if (moving) break;
    }
    if ((moving && speed) || due.length === 0) await sleep(MOVING_POLL_MS, signal);
  }
}

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}
