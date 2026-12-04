import {
  createDiagnosticScanSchema,
  decodeDtc,
  decodeDtcReply,
  decodeMonitorStatus,
  dtcSystem,
  dtcUrgency,
  isManufacturerDtc,
  loadDtcLibrary,
} from "@automate/shared";
import { describe, expect, it, vi } from "vitest";

import { fromSaved, runDtcScan, toScanInput } from "./dtc-scan";
import { parseProtocol } from "./elm-parse";
import { Elm327, initialise, isAllowedCommand } from "./elm327";
import { ObdError } from "./errors";
import { decodeVin, vinMatches } from "./obd-client";
import { openSimulatorTransport } from "./simulator-transport";
import type { ObdTransport } from "./transport";

const CAN = parseProtocol(["A6"])!;
const KWP = parseProtocol(["A4"])!;

/** An ELM327 whose car answers through `answer`; `null` drops the link. */
function adapter(answer: (command: string) => string[] | null) {
  const writes: string[] = [];
  const transport: ObdTransport = {
    kind: "SERIAL",
    name: "Fake adapter",
    onData: null,
    onClose: null,
    async write(text) {
      const command = text.trim();
      writes.push(command);
      const lines = answer(command);
      if (!lines) {
        setTimeout(() => transport.onClose?.(new ObdError("CONNECTION_LOST", "gone")), 0);
        return;
      }
      setTimeout(() => transport.onData?.(`${lines.join("\r")}\r\r>`), 0);
    },
    close: vi.fn(async () => transport.onClose?.()),
  };
  return { elm: new Elm327(transport), writes };
}

const scanWith = (elm: Elm327, protocol = CAN, supported = new Map([[0x01, ["7E8"]]])) =>
  runDtcScan({ elm, protocol, supported, onUpdate: () => undefined });

describe("trouble code decoding (SAE J2012)", () => {
  it("turns two bytes into a code", () => {
    expect(decodeDtc(0x01, 0x33)).toBe("P0133");
    expect(decodeDtc(0x41, 0x23)).toBe("C0123");
    expect(decodeDtc(0x81, 0x11)).toBe("B0111");
    // Wikipedia's example: C158 → U0158.
    expect(decodeDtc(0xc1, 0x58)).toBe("U0158");
    expect(decodeDtc(0x20, 0x02)).toBe("P2002");
    expect(decodeDtc(0x00, 0x00)).toBeNull();
  });

  it("reads CAN replies (with a count) and the older ones (three per message, padded)", () => {
    expect(decodeDtcReply([0x43, 0x02, 0x03, 0x01, 0x04, 0x20], "STORED", true)).toEqual([
      "P0301",
      "P0420",
    ]);
    expect(decodeDtcReply([0x43, 0x00], "STORED", true)).toEqual([]);
    expect(decodeDtcReply([0x47, 0x01, 0x33, 0, 0, 0, 0], "PENDING", false)).toEqual(["P0133"]);
    expect(decodeDtcReply([0x43, 0x01, 0x33], "PENDING", false)).toBeNull();
  });

  it("decodes the check-engine light and the readiness monitors (01 01)", () => {
    const status = decodeMonitorStatus([0x41, 0x01, 0x82, 0x07, 0x65, 0x04]);
    expect(status).toMatchObject({ milOn: true, confirmedCount: 2, ignition: "SPARK" });
    expect(status?.monitors).toEqual([
      { name: "Misfire", state: "COMPLETE" },
      { name: "Fuel system", state: "COMPLETE" },
      { name: "Components", state: "COMPLETE" },
      { name: "Catalyst", state: "COMPLETE" },
      { name: "Heated catalyst", state: "UNSUPPORTED" },
      { name: "Evaporative system", state: "INCOMPLETE" },
      { name: "Secondary air system", state: "UNSUPPORTED" },
      { name: "Gasoline particulate filter", state: "UNSUPPORTED" },
      { name: "Oxygen sensor", state: "COMPLETE" },
      { name: "Oxygen sensor heater", state: "COMPLETE" },
      { name: "EGR or VVT system", state: "UNSUPPORTED" },
    ]);
    // A diesel: the reserved bits are left out; the misfire monitor isn't complete.
    const diesel = decodeMonitorStatus([0x41, 0x01, 0x00, 0x1f, 0xff, 0x40]);
    expect(diesel).toMatchObject({ milOn: false, confirmedCount: 0, ignition: "COMPRESSION" });
    expect(diesel?.monitors.map(({ name }) => name)).not.toContain("Catalyst");
    expect(diesel?.monitors).toContainEqual({ name: "Misfire", state: "INCOMPLETE" });
    expect(diesel?.monitors).toContainEqual({ name: "Particulate filter", state: "INCOMPLETE" });
    expect(diesel?.monitors).toHaveLength(9);
  });

  it("names the system, and never gives maker codes a generic meaning", () => {
    expect(dtcSystem("P0301")).toBe("Powertrain · Ignition system or misfire");
    expect(dtcSystem("P0420")).toBe("Powertrain · Auxiliary emission controls");
    expect(dtcSystem("U0100")).toBe("Network");
    expect(dtcSystem("P1234")).toBe("Powertrain");
    expect(["P1234", "P3000", "B1001", "C2100", "U1000"].map(isManufacturerDtc)).toEqual([
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(["P0420", "P2002", "P3400", "U0100", "U3000"].some(isManufacturerDtc)).toBe(false);
  });

  it("says how soon, from what the car reported", () => {
    expect(dtcUrgency("P0301", ["STORED"], true).level).toBe("PROMPT");
    expect(dtcUrgency("P0420", ["STORED", "PERMANENT"], true)).toMatchObject({
      level: "SOON",
      reason: "Confirmed by the car, and the check-engine light is on.",
    });
    expect(dtcUrgency("P0171", ["PENDING"], true).level).toBe("WATCH");
    expect(dtcUrgency("P0442", ["STORED"], null).reason).toBe("Confirmed by the car.");
  });

  it("describes generic codes from OBDex and labels unknown ones", async () => {
    const library = await loadDtcLibrary();
    expect(library.describe("P0420")).toMatchObject({
      known: true,
      title: "Catalyst System Efficiency Below Threshold Bank 1",
    });
    const misfire = library.describe("P0301");
    expect(misfire.known && misfire.causes.length).toBeGreaterThan(0);
    expect(library.describe("P1234")).toEqual({ known: false, manufacturer: true });
    expect(library.describe("B3FFF")).toEqual({ known: false, manufacturer: false });
  });
});

describe("runDtcScan", () => {
  it("reads every step from the simulator, sending only read-only requests", async () => {
    const transport = await openSimulatorTransport();
    const writes: string[] = [];
    const write = transport.write.bind(transport);
    transport.write = (text) => {
      writes.push(text.trim());
      return write(text);
    };
    const elm = new Elm327(transport);
    const { protocol, supported } = await initialise(elm);
    const scan = await runDtcScan({ elm, protocol, supported, onUpdate: () => undefined });

    expect(Object.values(scan.steps).every(({ state }) => state === "done")).toBe(true);
    expect(scan.statuses.map(({ ecu, milOn }) => [ecu, milOn])).toEqual([
      ["7E8", true],
      ["7E9", false],
    ]);
    expect(scan.codes).toEqual([
      { code: "P0301", kind: "STORED", ecu: "7E8" },
      { code: "P0420", kind: "STORED", ecu: "7E8" },
      { code: "P0171", kind: "PENDING", ecu: "7E8" },
      { code: "P0420", kind: "PERMANENT", ecu: "7E8" },
    ]);
    expect(scan.freezeFrame).toMatchObject({ code: "P0301", ecu: "7E8" });
    expect(scan.freezeFrame?.values).toContainEqual({ pid: 0x0c, value: 2150 });
    // Ambient temperature (46) isn't in the frame: left out, not 0.
    expect(scan.freezeFrame?.values.map(({ pid }) => pid)).not.toContain(0x46);
    expect(scan.counters[0x31]).toBe(1234);
    expect(writes.every((command) => isAllowedCommand(command))).toBe(true);
    expect(writes).not.toContain("04");
    await elm.close();
  });

  it("decodes the older protocols' replies (KWP, three codes per message)", async () => {
    const { elm } = adapter((command) =>
      command === "03"
        ? ["48 6B 10 43 01 33 03 01 04 20 AA", "48 6B 10 43 01 71 00 00 00 00 BB"]
        : command === "0101"
          ? ["48 6B 10 41 01 84 07 65 04 CC"]
          : ["NO DATA"],
    );
    const scan = await scanWith(elm, KWP, new Map([[0x01, ["10"]]]));
    expect(scan.codes.map(({ code, ecu }) => `${code}@${ecu}`)).toEqual([
      "P0133@10",
      "P0301@10",
      "P0420@10",
      "P0171@10",
    ]);
    expect(scan.statuses[0]).toMatchObject({ ecu: "10", milOn: true, confirmedCount: 4 });
    // NO DATA for pending and permanent codes, and no freeze frame: nothing to report.
    expect(scan.steps.PENDING).toEqual({ state: "done" });
    expect(scan.freezeFrame).toBeNull();
  });

  it("keeps going when a step fails, and marks what the car declined", async () => {
    const { elm } = adapter((command) =>
      command === "07"
        ? ["CAN ERROR"]
        : command === "0A"
          ? ["7E8 03 7F 0A 11"]
          : command === "03"
            ? ["7E8 04 43 01 01 33"]
            : ["NO DATA"],
    );
    const scan = await scanWith(elm);
    expect(scan.steps).toMatchObject({
      STATUS: { state: "failed", problem: "NO_ANSWER" },
      STORED: { state: "done" },
      PENDING: { state: "failed", problem: "UNREADABLE" },
      PERMANENT: { state: "unsupported" },
      FREEZE_FRAME: { state: "done" },
      COUNTERS: { state: "unsupported" },
    });
    expect(scan.codes).toEqual([{ code: "P0133", kind: "STORED", ecu: "7E8" }]);
  });

  it("keeps what it read when the link drops, and marks the rest failed", async () => {
    const { elm, writes } = adapter((command) =>
      command === "0101" ? ["7E8 06 41 01 00 07 65 00"] : null,
    );
    const scan = await scanWith(elm);
    expect(scan.statuses).toHaveLength(1);
    expect(scan.steps.STATUS).toEqual({ state: "done" });
    expect(scan.steps.STORED).toEqual({ state: "failed", problem: "NO_ANSWER" });
    expect(scan.steps.COUNTERS).toEqual({ state: "failed", problem: "NO_ANSWER" });
    expect(writes).toEqual(["0101", "03"]);
    expect(scan.finishedAt).not.toBeNull();
  });
});

describe("saving a scan", () => {
  it("turns a scan into what the API accepts, and back into the same cards", async () => {
    const elm = new Elm327(await openSimulatorTransport());
    const info = await initialise(elm);
    const scan = await runDtcScan({ ...info, elm, onUpdate: () => undefined });
    await elm.close();
    const input = toScanInput(
      scan,
      { ...info, transport: "BLE", name: "OBDLink CX" },
      "0190d4a2-0000-7000-8000-0000000000aa",
    );
    const parsed = createDiagnosticScanSchema.safeParse(input);
    expect(parsed.error?.issues).toBeUndefined();
    expect(input.counters).toContainEqual({ pid: 0x31, value: 1234 });
    const saved = fromSaved({
      ...parsed.data!,
      scannedAt: new Date(scan.startedAt).toISOString(),
    } as never);
    expect(saved).toMatchObject({ codes: scan.codes, freezeFrame: scan.freezeFrame });
    expect(saved.counters[0x31]).toBe(1234);
  });
});

describe("decodeVin", () => {
  const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));

  it("reads CAN's one message and the older protocols' five", () => {
    expect(
      decodeVin([{ ecu: "7E8", bytes: [0x49, 0x02, 0x01, ...ascii("MA3EWDE1S00123456")] }]),
    ).toBe("MA3EWDE1S00123456");
    // The older protocols: five messages, out of order here, the first padded with zeros.
    expect(
      decodeVin(
        [
          { ecu: "10", bytes: [0x49, 0x02, 0x01, 0, 0, 0, ...ascii("M")] },
          ...["A3EW", "DE1S", "0012", "3456"].map((part, index) => ({
            ecu: "10",
            bytes: [0x49, 0x02, index + 2, ...ascii(part)],
          })),
        ].reverse(),
      ),
    ).toBe("MA3EWDE1S00123456");
  });

  it("gives null for anything that isn't a VIN", () => {
    expect(decodeVin([])).toBeNull();
    expect(decodeVin([{ ecu: "7E8", bytes: [0x49, 0x02, 0x01, ...ascii("SHORT")] }])).toBeNull();
    expect(decodeVin([{ ecu: "7E8", bytes: [0x7f, 0x09, 0x12] }])).toBeNull();
  });

  it("matches a full VIN, or the chassis number's last characters", () => {
    expect(vinMatches("MA3EWDE1S00123456", "MA3EWDE1S00123456")).toBe(true);
    expect(vinMatches("MA3EWDE1S00123456", "123456")).toBe(true);
    expect(vinMatches("MA3EWDE1S00123456", "MA3EWDE1S00999999")).toBe(false);
  });
});
