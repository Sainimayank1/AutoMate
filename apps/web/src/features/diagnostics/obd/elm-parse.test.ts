import { describe, expect, it } from "vitest";

import {
  elmFailure,
  parseObdReply,
  parseProtocol,
  parseVoltage,
  type Protocol,
  replyLines,
} from "./elm-parse";

const can11 = parseProtocol(["A6"])!;
const can29 = parseProtocol(["7"])!;
const legacy = parseProtocol(["A3"])!;

describe("adapter read-outs", () => {
  it("reads the protocol from ATDPN", () => {
    expect(can11).toEqual<Protocol>({
      code: "6",
      name: "ISO 15765-4 CAN (11-bit, 500 kbaud)",
      family: "CAN_11",
      automatic: true,
    });
    expect(can29).toMatchObject({ code: "7", family: "CAN_29", automatic: false });
    expect(legacy).toMatchObject({ code: "3", family: "LEGACY" });
    expect(parseProtocol(["?"])).toBeNull();
    expect(parseProtocol([])).toBeNull();
  });

  it("reads the adapter's voltage, or nothing", () => {
    expect(parseVoltage(["12.6V"])).toBe(12.6);
    expect(parseVoltage(["14.25 V"])).toBe(14.25);
    expect(parseVoltage(["?"])).toBeNull();
    expect(parseVoltage([])).toBeNull();
  });
});

describe("replyLines", () => {
  it("drops the echo, status noise, blank lines and stray bytes", () => {
    expect(replyLines("ATZ\r\r\rELM327 v1.5\r\r", "ATZ")).toEqual(["ELM327 v1.5"]);
    expect(replyLines("0100\rSEARCHING...\r7E8 06 41 00 BE 3F 80 13\r\r", "0100")).toEqual([
      "7E8 06 41 00 BE 3F 80 13",
    ]);
    expect(replyLines("\0BUS INIT: ...OK\r\n48 6B 10 41 00 BE 3F 80 13 16\r\n", "0100")).toEqual([
      "48 6B 10 41 00 BE 3F 80 13 16",
    ]);
  });
});

describe("elmFailure", () => {
  it.each([
    ["NO DATA", "NO_DATA"],
    ["UNABLE TO CONNECT", "NO_VEHICLE"],
    ["BUS INIT: ...ERROR", "NO_VEHICLE"],
    ["CAN ERROR", "BUS_ERROR"],
    ["BUS BUSY", "BUS_ERROR"],
    ["ERR94", "BUS_ERROR"],
    ["BUFFER FULL", "BUFFER_FULL"],
    ["?", "NOT_UNDERSTOOD"],
    ["STOPPED", "STOPPED"],
    ["7E8 06 41 0C 1A <DATA ERROR", "DATA_ERROR"],
    ["<RX ERROR", "DATA_ERROR"],
    ["LV RESET", "LOW_POWER"],
  ])("%s is %s", (line, failure) => {
    expect(elmFailure(line)).toBe(failure);
  });

  it("leaves data and plain answers alone", () => {
    expect(elmFailure("7E8064100BE3F8013")).toBeNull();
    expect(elmFailure("OK")).toBeNull();
    expect(elmFailure("ELM327 v1.5")).toBeNull();
  });
});

describe("parseObdReply", () => {
  it("splits CAN single frames by ECU, with or without spaces and padding", () => {
    expect(parseObdReply(["7E8064100BE3F801300", "7E9 06 41 00 00 08 00 00 AA"], can11)).toEqual({
      ok: true,
      messages: [
        { ecu: "7E8", bytes: [0x41, 0x00, 0xbe, 0x3f, 0x80, 0x13] },
        { ecu: "7E9", bytes: [0x41, 0x00, 0x00, 0x08, 0x00, 0x00] },
      ],
      rejected: [],
    });
  });

  it("names a 29-bit ECU by its sender address", () => {
    const reply = parseObdReply(["18DAF110 04 41 0C 1A F8"], can29);
    expect(reply).toMatchObject({
      ok: true,
      messages: [{ ecu: "10", bytes: [0x41, 0x0c, 0x1a, 0xf8] }],
    });
  });

  it("joins a multi-frame reply (a VIN)", () => {
    const reply = parseObdReply(
      ["7E8 10 14 49 02 01 31 44 34", "7E8 21 47 50 30 30 52 35 35", "7E8 22 42 31 32 33 34 35 36"],
      can11,
    );
    expect(reply.ok && reply.messages).toEqual([
      {
        ecu: "7E8",
        bytes: [0x49, 0x02, 0x01, ...Array.from("1D4GP00R55B123456", (c) => c.charCodeAt(0))],
      },
    ]);
  });

  it("refuses a multi-frame reply with a missing frame instead of guessing", () => {
    const reply = parseObdReply(
      ["7E8 10 14 49 02 01 31 44 34", "7E8 22 42 31 32 33 34 35 36"],
      can11,
    );
    expect(reply).toEqual({
      ok: false,
      failure: "DATA_ERROR",
      text: "7E8 10 14 49 02 01 31 44 34 7E8 22 42 31 32 33 34 35 36",
    });
  });

  it("reads older protocols: three header bytes and a checksum", () => {
    expect(parseObdReply(["48 6B 10 41 0C 1A F8 9C"], legacy)).toEqual({
      ok: true,
      messages: [{ ecu: "10", bytes: [0x41, 0x0c, 0x1a, 0xf8] }],
      rejected: [],
    });
  });

  it("keeps the good ECU when another line is broken", () => {
    expect(
      parseObdReply(
        ["7E8 04 41 0C 1A F8", "7E9 04 41 0C 1A <DATA ERROR", "7E8 04 41 0C ZZ"],
        can11,
      ),
    ).toEqual({
      ok: true,
      messages: [{ ecu: "7E8", bytes: [0x41, 0x0c, 0x1a, 0xf8] }],
      rejected: ["7E9 04 41 0C 1A <DATA ERROR", "7E8 04 41 0C ZZ"],
    });
  });

  it("reports the adapter's answer when nothing usable came back", () => {
    expect(parseObdReply(["NO DATA"], can11)).toEqual({
      ok: false,
      failure: "NO_DATA",
      text: "NO DATA",
    });
    expect(parseObdReply([], can11)).toEqual({ ok: false, failure: "NO_DATA", text: "" });
    // A single frame claiming more bytes than it carries.
    expect(parseObdReply(["7E8 07 41 0C 1A F8"], can11)).toMatchObject({
      ok: false,
      failure: "DATA_ERROR",
    });
  });
});
