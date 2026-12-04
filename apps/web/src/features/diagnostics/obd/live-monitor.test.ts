import { OBD_LIVE_PIDS } from "@automate/shared";
import { describe, expect, it, vi } from "vitest";

import { parseProtocol } from "./elm-parse";
import { Elm327, initialise } from "./elm327";
import { ObdError } from "./errors";
import { runLiveMonitor } from "./live-monitor";
import { discoverSupportedPids, readPid, type SupportedPids } from "./obd-client";
import { openSimulatorTransport } from "./simulator-transport";
import type { ObdTransport } from "./transport";

const CAN = parseProtocol(["A6"])!;
const definition = (pid: number) => OBD_LIVE_PIDS.find((item) => item.pid === pid)!;

/** An ELM327 whose car answers through `answer` (reply lines for a command, already spaced). */
function adapter(answer: (command: string) => string[]) {
  const writes: string[] = [];
  const transport: ObdTransport = {
    kind: "BLE",
    name: "Fake adapter",
    onData: null,
    onClose: null,
    async write(text) {
      const command = text.trim();
      writes.push(command);
      const lines = answer(command);
      setTimeout(() => transport.onData?.(`${lines.join("\r")}\r\r>`), 0);
    },
    close: vi.fn(async () => transport.onClose?.()),
  };
  return { elm: new Elm327(transport), writes, transport };
}

describe("discoverSupportedPids", () => {
  it("follows the bitmaps across blocks and ECUs (simulator)", async () => {
    const elm = new Elm327(await openSimulatorTransport());
    const { supported } = await initialise(elm);
    expect(supported.get(0x0c)).toEqual(["7E8"]);
    expect(supported.get(0x0d)).toEqual(["7E8", "7E9"]);
    expect(supported.get(0x42)).toEqual(["7E8"]);
    expect(supported.get(0x46)).toEqual(["7E8"]);
    expect(supported.has(0x2f)).toBe(false);
    await elm.close();
  });

  it("stops when no ECU reports another block", async () => {
    const { elm, writes } = adapter(() => ["NO DATA"]);
    const supported = await discoverSupportedPids(elm, CAN, ["7E8 06 41 00 80 00 00 00"]);
    expect([...supported.keys()]).toEqual([0x01]);
    expect(writes).toEqual([]);
  });
});

describe("readPid", () => {
  it("prefers the engine's answer over another ECU's", async () => {
    const { elm } = adapter(() => ["7E9 03 41 0D 07", "7E8 03 41 0D 05"]);
    await expect(readPid(elm, CAN, definition(0x0d))).resolves.toMatchObject({
      state: "valid",
      value: 5,
      ecu: "7E8",
    });
  });

  it("turns NO DATA into unavailable, never 0", async () => {
    const { elm } = adapter(() => ["NO DATA"]);
    await expect(readPid(elm, CAN, definition(0x46))).resolves.toMatchObject({
      state: "unavailable",
      problem: "NO_ANSWER",
    });
  });

  it("marks refused and impossible answers", async () => {
    const refused = adapter(() => ["7E8 03 7F 01 12"]);
    await expect(readPid(refused.elm, CAN, definition(0x05))).resolves.toMatchObject({
      state: "unavailable",
      problem: "REFUSED",
    });
    const broken = adapter(() => ["7E8 03 41 05 FF"]);
    await expect(readPid(broken.elm, CAN, definition(0x05))).resolves.toMatchObject({
      state: "invalid",
      problem: "OUT_OF_RANGE",
    });
  });
});

describe("runLiveMonitor", () => {
  const supported: SupportedPids = new Map([
    [0x0c, ["7E8"]],
    [0x05, ["7E8"]],
    [0x0d, ["7E8"]],
    [0x04, ["7E8"]],
    [0x0f, ["7E8"]],
  ]);
  const ALL = OBD_LIVE_PIDS.map(({ pid }) => pid);

  function car(speed: () => number) {
    return adapter((command) => {
      const pid = command.slice(2);
      if (pid === "0D") return [`7E8 03 41 0D ${speed().toString(16).padStart(2, "0")}`];
      if (pid === "0C") return ["7E8 04 41 0C 0C 80"];
      return [`7E8 03 41 ${pid} 50`];
    });
  }

  async function run(elm: Elm327, until: (count: number) => boolean, pids = ALL) {
    const controller = new AbortController();
    const readings: number[] = [];
    await runLiveMonitor({
      elm,
      protocol: CAN,
      supported,
      pids,
      signal: controller.signal,
      onReading: (pid) => {
        readings.push(pid);
        if (until(readings.length)) controller.abort();
      },
    });
    return readings;
  }

  it("reads only supported PIDs, the fast ones every cycle and the rest less often", async () => {
    const { elm, writes } = car(() => 0);
    await run(elm, (count) => count >= 15);
    // Cycle 0 reads everything supported; cycles 1 and 2 only RPM, coolant and speed; cycle 3
    // adds the engine load (every 3rd).
    expect(writes).toEqual([
      ...["010C", "0105", "010D", "0104", "010F"],
      ...["010C", "0105", "010D"],
      ...["010C", "0105", "010D"],
      ...["010C", "0105", "010D", "0104"],
    ]);
    expect(writes).not.toContain("012F");
  });

  it("skips sensors the user hid, but keeps reading the speed", async () => {
    const { elm, writes } = car(() => 0);
    await run(elm, (count) => count >= 2, [0x0c]);
    expect(writes).toEqual(["010C", "010D"]);
  });

  it("reads only the speed while the car moves, and resumes when it stops", async () => {
    let speed = 24;
    const { elm, writes } = car(() => speed);
    await run(elm, (count) => {
      // The car stops after reporting 24 km/h once.
      if (count === 3) speed = 0;
      return count >= 5;
    });
    // RPM, coolant, speed 24: the rest of the cycle is skipped and, a second later, only the
    // speed is read; at 0 the cycle starts again.
    expect(writes).toEqual(["010C", "0105", "010D", "010D", "010C"]);
  });

  it("rejects when the session ends", async () => {
    const { elm, transport } = car(() => 0);
    const controller = new AbortController();
    const running = runLiveMonitor({
      elm,
      protocol: CAN,
      supported,
      pids: ALL,
      signal: controller.signal,
      onReading: () => transport.onClose?.(new ObdError("CONNECTION_LOST", "gone")),
    });
    await expect(running).rejects.toMatchObject({ code: "CONNECTION_LOST" });
  });
});
