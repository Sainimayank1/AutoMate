/**
 * OBD-II service 01 (current data): the parameters AutoMate reads, with the SAE J1979 formulas.
 * A, B are the data bytes after the reply's service and PID bytes (41 0C A B). Pure functions:
 * the web app decodes live data and freeze frames with them, and the API will too (phase 4).
 */

export type ObdUnit =
  "rpm" | "°C" | "km/h" | "%" | "kPa" | "g/s" | "°" | "V" | "s" | "km" | "min" | "";

export type ObdPid = {
  pid: number;
  name: string;
  unit: ObdUnit;
  /** Data bytes in the reply. */
  bytes: number;
  /** A and B: the data bytes (B is 0 for one-byte values). */
  decode: (a: number, b: number) => number;
  /** The formula as SAE J1979 gives it, shown in the sensor's details. */
  formula: string;
  /** A decoded value outside this range is invalid and never shown. */
  min: number;
  max: number;
  /** Decimals worth showing. */
  decimals: number;
  /** Read every cycle (1), every 3rd or every 10th: fast-changing values first. */
  every: 1 | 3 | 10;
};

const percent = (a: number) => (a * 100) / 255;
const temperature = (a: number) => a - 40;
const fuelTrim = (a: number) => ((a - 128) * 100) / 128;

/**
 * In display order. Plausible ranges are narrower than the encodings where the encoding's ends
 * mean a fault (a coolant reading of 215 °C is a broken sensor, not a hot engine).
 */
export const OBD_LIVE_PIDS: readonly ObdPid[] = [
  {
    pid: 0x0c,
    name: "Engine speed",
    unit: "rpm",
    bytes: 2,
    decode: (a, b) => (a * 256 + b) / 4,
    formula: "(256 × A + B) ÷ 4",
    min: 0,
    max: 10_000,
    decimals: 0,
    every: 1,
  },
  {
    pid: 0x05,
    name: "Coolant temperature",
    unit: "°C",
    bytes: 1,
    decode: temperature,
    formula: "A − 40",
    min: -40,
    max: 150,
    decimals: 0,
    every: 1,
  },
  {
    pid: 0x0d,
    name: "Vehicle speed",
    unit: "km/h",
    bytes: 1,
    decode: (a) => a,
    formula: "A",
    min: 0,
    max: 255,
    decimals: 0,
    every: 1,
  },
  {
    pid: 0x04,
    name: "Engine load",
    unit: "%",
    bytes: 1,
    decode: percent,
    formula: "A × 100 ÷ 255",
    min: 0,
    max: 100,
    decimals: 1,
    every: 3,
  },
  {
    pid: 0x11,
    name: "Throttle position",
    unit: "%",
    bytes: 1,
    decode: percent,
    formula: "A × 100 ÷ 255",
    min: 0,
    max: 100,
    decimals: 1,
    every: 3,
  },
  {
    pid: 0x0f,
    name: "Intake air temperature",
    unit: "°C",
    bytes: 1,
    decode: temperature,
    formula: "A − 40",
    min: -40,
    max: 150,
    decimals: 0,
    every: 10,
  },
  {
    pid: 0x0b,
    name: "Intake manifold pressure",
    unit: "kPa",
    bytes: 1,
    decode: (a) => a,
    formula: "A",
    min: 0,
    max: 255,
    decimals: 0,
    every: 3,
  },
  {
    pid: 0x10,
    name: "Mass air flow",
    unit: "g/s",
    bytes: 2,
    decode: (a, b) => (a * 256 + b) / 100,
    formula: "(256 × A + B) ÷ 100",
    min: 0,
    max: 655.35,
    decimals: 2,
    every: 3,
  },
  {
    pid: 0x06,
    name: "Short-term fuel trim (bank 1)",
    unit: "%",
    bytes: 1,
    decode: fuelTrim,
    formula: "(A − 128) × 100 ÷ 128",
    min: -100,
    max: 99.22,
    decimals: 1,
    every: 10,
  },
  {
    pid: 0x07,
    name: "Long-term fuel trim (bank 1)",
    unit: "%",
    bytes: 1,
    decode: fuelTrim,
    formula: "(A − 128) × 100 ÷ 128",
    min: -100,
    max: 99.22,
    decimals: 1,
    every: 10,
  },
  {
    pid: 0x0e,
    name: "Timing advance",
    unit: "°",
    bytes: 1,
    decode: (a) => a / 2 - 64,
    formula: "A ÷ 2 − 64",
    min: -64,
    max: 63.5,
    decimals: 1,
    every: 10,
  },
  {
    pid: 0x42,
    name: "Control module voltage",
    unit: "V",
    bytes: 2,
    decode: (a, b) => (a * 256 + b) / 1000,
    formula: "(256 × A + B) ÷ 1000",
    min: 0,
    max: 30,
    decimals: 1,
    every: 10,
  },
  {
    pid: 0x2f,
    name: "Fuel level",
    unit: "%",
    bytes: 1,
    decode: percent,
    formula: "A × 100 ÷ 255",
    min: 0,
    max: 100,
    decimals: 0,
    every: 10,
  },
  {
    pid: 0x46,
    name: "Ambient air temperature",
    unit: "°C",
    bytes: 1,
    decode: temperature,
    formula: "A − 40",
    min: -40,
    max: 70,
    decimals: 0,
    every: 10,
  },
  {
    pid: 0x1f,
    name: "Run time since engine start",
    unit: "s",
    bytes: 2,
    decode: (a, b) => a * 256 + b,
    formula: "256 × A + B",
    min: 0,
    max: 65_535,
    decimals: 0,
    every: 10,
  },
];

export const OBD_PID_SPEED = 0x0d;

const word = (a: number, b: number) => a * 256 + b;

/** Read once per fault code scan: the time and distance with the check-engine light on and since codes were cleared. */
export const OBD_SCAN_PIDS: readonly ObdPid[] = [
  {
    pid: 0x21,
    name: "Distance with the check-engine light on",
    unit: "km",
    bytes: 2,
    decode: word,
    formula: "256 × A + B",
    min: 0,
    max: 65_535,
    decimals: 0,
    every: 10,
  },
  {
    pid: 0x4d,
    name: "Time with the check-engine light on",
    unit: "min",
    bytes: 2,
    decode: word,
    formula: "256 × A + B",
    min: 0,
    max: 65_535,
    decimals: 0,
    every: 10,
  },
  {
    pid: 0x31,
    name: "Distance since codes were cleared",
    unit: "km",
    bytes: 2,
    decode: word,
    formula: "256 × A + B",
    min: 0,
    max: 65_535,
    decimals: 0,
    every: 10,
  },
  {
    pid: 0x4e,
    name: "Time since codes were cleared",
    unit: "min",
    bytes: 2,
    decode: word,
    formula: "256 × A + B",
    min: 0,
    max: 65_535,
    decimals: 0,
    every: 10,
  },
  {
    pid: 0x30,
    name: "Warm-ups since codes were cleared",
    unit: "",
    bytes: 1,
    decode: (a) => a,
    formula: "A",
    min: 0,
    max: 255,
    decimals: 0,
    every: 10,
  },
];

/** 0x0c → "0C". */
export const pidHex = (pid: number) => pid.toString(16).toUpperCase().padStart(2, "0");

export type ObdPidValue =
  | { ok: true; value: number }
  | {
      ok: false;
      /** Not this PID's reply, or too short; or a value the sensor can't really read. */
      reason: "WRONG_REPLY" | "OUT_OF_RANGE";
    };

/** One ECU's reply bytes (41 PID A B…) → the value, or why it can't be trusted. */
export function decodeObdPid(definition: ObdPid, bytes: readonly number[]): ObdPidValue {
  if (bytes[0] !== 0x41 || bytes[1] !== definition.pid || bytes.length < 2 + definition.bytes) {
    return { ok: false, reason: "WRONG_REPLY" };
  }
  const value = definition.decode(bytes[2] ?? 0, definition.bytes > 1 ? (bytes[3] ?? 0) : 0);
  return value >= definition.min && value <= definition.max
    ? { ok: true, value }
    : { ok: false, reason: "OUT_OF_RANGE" };
}

/**
 * A service 02 reply (42 PID frame A B…): the value the car stored with frame 0, decoded as
 * service 01 does.
 */
export function decodeFreezeFramePid(definition: ObdPid, bytes: readonly number[]): ObdPidValue {
  if (bytes[0] !== 0x42 || bytes[2] !== 0x00) return { ok: false, reason: "WRONG_REPLY" };
  return decodeObdPid(definition, [0x41, ...bytes.slice(1, 2), ...bytes.slice(3)]);
}

/**
 * A reply to 01 00, 01 20, 01 40…: the PIDs of the next 32 the ECU supports, and whether it
 * answers the next block (the block's last bit). Null when it isn't such a reply.
 */
export function decodeSupportedPids(
  bytes: readonly number[],
): { block: number; pids: number[]; more: boolean } | null {
  const block = bytes[1] ?? -1;
  if (bytes.length < 6 || bytes[0] !== 0x41 || block % 0x20 !== 0 || block > 0xe0) return null;
  const pids: number[] = [];
  for (let bit = 0; bit < 32; bit++) {
    if ((bytes[2 + (bit >> 3)] ?? 0) & (0x80 >> (bit & 7))) pids.push(block + bit + 1);
  }
  const next = block + 0x20;
  return { block, pids: pids.filter((pid) => pid !== next), more: pids.includes(next) };
}
