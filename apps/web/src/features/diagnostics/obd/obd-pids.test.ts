import {
  decodeObdPid,
  decodeSupportedPids,
  OBD_LIVE_PIDS,
  type ObdPid,
  pidHex,
} from "@automate/shared";
import { describe, expect, it } from "vitest";

const definition = (pid: number) => OBD_LIVE_PIDS.find((item) => item.pid === pid) as ObdPid;
const bytes = (hex: string) => hex.split(" ").map((pair) => parseInt(pair, 16));

describe("OBD-II PID formulas (SAE J1979)", () => {
  // Published examples (the J1979 formulas as tabulated on Wikipedia's "OBD-II PIDs" page).
  it.each([
    ["41 0C 1A F8", 1726],
    ["41 05 7B", 83],
    ["41 0D 32", 50],
    ["41 04 FF", 100],
    ["41 11 33", 20],
    ["41 0F 4A", 34],
    ["41 0B 1F", 31],
    ["41 10 01 56", 3.42],
    ["41 06 80", 0],
    ["41 07 7E", -1.5625],
    ["41 0E 8D", 6.5],
    ["41 42 37 14", 14.1],
    ["41 2F 9E", 61.96],
    ["41 46 50", 40],
    ["41 1F 00 FC", 252],
  ])("%s → %d", (reply, expected) => {
    const parsed = bytes(reply);
    const result = decodeObdPid(definition(parsed[1]!), parsed);
    expect(result.ok && result.value).toBeCloseTo(expected, 2);
  });

  it("covers every PID in the registry", () => {
    expect(OBD_LIVE_PIDS.map(({ pid }) => pidHex(pid)).sort()).toEqual(
      [
        "0C",
        "05",
        "0D",
        "04",
        "11",
        "0F",
        "0B",
        "10",
        "06",
        "07",
        "0E",
        "42",
        "2F",
        "46",
        "1F",
      ].sort(),
    );
  });

  it("refuses replies that aren't this PID's, and values no sensor reads", () => {
    expect(decodeObdPid(definition(0x0c), bytes("41 0D 32"))).toEqual({
      ok: false,
      reason: "WRONG_REPLY",
    });
    expect(decodeObdPid(definition(0x0c), bytes("41 0C 1A"))).toEqual({
      ok: false,
      reason: "WRONG_REPLY",
    });
    expect(decodeObdPid(definition(0x05), bytes("7F 01 12"))).toEqual({
      ok: false,
      reason: "WRONG_REPLY",
    });
    // 215 °C and 16,384 rpm are the encodings' ends: broken sensors, not readings.
    expect(decodeObdPid(definition(0x05), bytes("41 05 FF"))).toEqual({
      ok: false,
      reason: "OUT_OF_RANGE",
    });
    expect(decodeObdPid(definition(0x0c), bytes("41 0C FF FF"))).toEqual({
      ok: false,
      reason: "OUT_OF_RANGE",
    });
    // Zero is a real answer, shown as 0.
    expect(decodeObdPid(definition(0x0d), bytes("41 0D 00"))).toEqual({ ok: true, value: 0 });
  });
});

describe("supported PIDs", () => {
  it("decodes a bitmap and whether the next block exists", () => {
    expect(decodeSupportedPids(bytes("41 00 BE 1F A8 13"))).toEqual({
      block: 0,
      pids: [
        0x01, 0x03, 0x04, 0x05, 0x06, 0x07, 0x0c, 0x0d, 0x0e, 0x0f, 0x10, 0x11, 0x13, 0x15, 0x1c,
        0x1f,
      ],
      more: true,
    });
    expect(decodeSupportedPids(bytes("41 40 44 00 00 00"))).toEqual({
      block: 0x40,
      pids: [0x42, 0x46],
      more: false,
    });
  });

  it("ignores anything that isn't a bitmap reply", () => {
    expect(decodeSupportedPids(bytes("41 0C 1A F8"))).toBeNull();
    expect(decodeSupportedPids(bytes("41 20 80 00"))).toBeNull();
    expect(decodeSupportedPids(bytes("7F 01 12"))).toBeNull();
  });
});
