import { describe, expect, it, vi } from "vitest";

import { Elm327, initialise, isAllowedCommand } from "./elm327";
import { ObdError } from "./errors";
import { openSimulatorTransport } from "./simulator-transport";
import type { ObdTransport } from "./transport";

/** A transport the test drives: it records writes and answers through `reply`. */
function fakeTransport(reply?: (command: string) => string | null) {
  const writes: string[] = [];
  const transport: ObdTransport = {
    kind: "BLE",
    name: "Fake adapter",
    onData: null,
    onClose: null,
    async write(text) {
      writes.push(text);
      const answer = reply?.(text.trim());
      if (answer != null) setTimeout(() => transport.onData?.(answer), 0);
    },
    close: vi.fn(async () => transport.onClose?.()),
  };
  return { transport, writes, emit: (text: string) => transport.onData?.(text) };
}

describe("Elm327", () => {
  it("writes the next command only after the previous reply's prompt", async () => {
    const { transport, writes, emit } = fakeTransport();
    const elm = new Elm327(transport);
    const first = elm.send("010C");
    const second = elm.send("010D");
    await Promise.resolve();
    expect(writes).toEqual(["010C\r"]);

    // The reply arrives in pieces (BLE notifications), with the echo and the prompt.
    emit("01");
    emit("0C\r7E8 04 41 0C");
    expect(writes).toEqual(["010C\r"]);
    emit(" 1A F8\r\r>");
    await expect(first).resolves.toEqual(["7E8 04 41 0C 1A F8"]);
    await vi.waitFor(() => expect(writes).toEqual(["010C\r", "010D\r"]));
    emit("7E8 03 41 0D 00\r\r>");
    await expect(second).resolves.toEqual(["7E8 03 41 0D 00"]);
  });

  it("never sends anything outside the read-only allowlist", async () => {
    const { transport, writes } = fakeTransport(() => "OK\r\r>");
    const elm = new Elm327(transport);
    for (const command of [
      "04",
      "0400",
      "ATMA",
      "ATPP0CSV01",
      "ATSH7E0",
      "0100\r04",
      "2E0101",
      "3E",
    ]) {
      await expect(elm.send(command)).rejects.toMatchObject({ code: "COMMAND_BLOCKED" });
    }
    expect(writes).toEqual([]);
    expect(isAllowedCommand("0100")).toBe(true);
    expect(isAllowedCommand("020C00")).toBe(true);
    expect(isAllowedCommand("0A")).toBe(true);
    expect(isAllowedCommand("0902")).toBe(true);
  });

  it("ends the session when the adapter stops answering", async () => {
    const { transport } = fakeTransport();
    const elm = new Elm327(transport);
    const onClose = vi.fn();
    elm.onClose = onClose;
    await expect(elm.send("0100", 20)).rejects.toMatchObject({ code: "TIMEOUT" });
    expect(onClose).toHaveBeenCalledWith(expect.objectContaining({ code: "TIMEOUT" }));
    expect(transport.close).toHaveBeenCalled();
    await expect(elm.send("ATRV")).rejects.toMatchObject({ code: "TIMEOUT" });
  });

  it("rejects the waiting command when the link drops", async () => {
    const { transport } = fakeTransport();
    const elm = new Elm327(transport);
    const onClose = vi.fn();
    elm.onClose = onClose;
    const pending = elm.send("010C");
    await Promise.resolve();
    transport.onClose?.(new ObdError("CONNECTION_LOST", "gone"));
    await expect(pending).rejects.toMatchObject({ code: "CONNECTION_LOST" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("closing on purpose doesn't report a lost connection", async () => {
    const { transport } = fakeTransport();
    const elm = new Elm327(transport);
    const onClose = vi.fn();
    elm.onClose = onClose;
    const pending = elm.send("010C");
    await elm.close();
    await expect(pending).rejects.toMatchObject({ code: "CONNECTION_LOST" });
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("initialise", () => {
  it("sets the adapter up and finds the protocol and ECUs (simulator)", async () => {
    const elm = new Elm327(await openSimulatorTransport());
    const steps: string[] = [];
    await expect(initialise(elm, (step) => steps.push(step))).resolves.toEqual({
      version: "ELM327 v1.5",
      voltage: 12.6,
      protocol: {
        code: "6",
        name: "ISO 15765-4 CAN (11-bit, 500 kbaud)",
        family: "CAN_11",
        automatic: true,
      },
      ecus: ["7E8", "7E9"],
      supported: expect.any(Map),
    });
    expect(steps).toEqual(["initialising", "searching"]);
    await elm.close();
  });

  const adapter = (answers: Record<string, string>) =>
    fakeTransport(
      (command) => `${answers[command] ?? (command.startsWith("AT") ? "OK" : "NO DATA")}\r\r>`,
    );

  it("says the car didn't answer when the search fails", async () => {
    const { transport } = adapter({ "0100": "SEARCHING...\rUNABLE TO CONNECT", ATRV: "12.1V" });
    await expect(initialise(new Elm327(transport))).rejects.toMatchObject({ code: "NO_VEHICLE" });
  });

  it("refuses an adapter that won't turn headers on", async () => {
    const { transport } = adapter({ ATH1: "?" });
    await expect(initialise(new Elm327(transport))).rejects.toMatchObject({
      code: "ADAPTER_ERROR",
    });
  });

  it("finds no car when only negative or unrelated replies come back", async () => {
    const { transport } = adapter({ "0100": "7E8 03 7F 01 11", ATDPN: "A6" });
    await expect(initialise(new Elm327(transport))).rejects.toMatchObject({ code: "NO_VEHICLE" });
  });
});
