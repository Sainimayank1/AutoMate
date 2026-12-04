/**
 * Diagnostic trouble codes (SAE J2012 / ISO 15031-6) and the monitor status (service 01 PID 01):
 * pure functions shared by the web app and the API. Bytes start at the reply's service byte.
 */

export type DtcKind = "STORED" | "PENDING" | "PERMANENT";

/** The reply's service byte for each request: 03 → 43, 07 → 47, 0A → 4A. */
export const DTC_SERVICES: Record<DtcKind, { request: string; reply: number }> = {
  STORED: { request: "03", reply: 0x43 },
  PENDING: { request: "07", reply: 0x47 },
  PERMANENT: { request: "0A", reply: 0x4a },
};

const LETTERS = ["P", "C", "B", "U"];
const hexDigit = (value: number) => value.toString(16).toUpperCase();

/** Two bytes → "P0133"; null for 00 00 (padding). */
export function decodeDtc(a: number, b: number): string | null {
  if (a === 0 && b === 0) return null;
  return `${LETTERS[a >> 6]}${(a >> 4) & 0x03}${hexDigit(a & 0x0f)}${hexDigit(b >> 4)}${hexDigit(b & 0x0f)}`;
}

/**
 * One ECU message answering 03, 07 or 0A → its codes; null when it isn't that reply. On CAN the
 * service byte is followed by a count; the older protocols send three codes per message, padded
 * with 00 00.
 */
export function decodeDtcReply(
  bytes: readonly number[],
  kind: DtcKind,
  can: boolean,
): string[] | null {
  if (bytes[0] !== DTC_SERVICES[kind].reply) return null;
  const data = bytes.slice(can ? 2 : 1);
  const codes: string[] = [];
  for (let index = 0; index + 1 < data.length; index += 2) {
    const code = decodeDtc(data[index] ?? 0, data[index + 1] ?? 0);
    if (code && !codes.includes(code)) codes.push(code);
  }
  return codes;
}

/** Codes the car maker defines (P1, P30–P33, B1/B2, C1/C2, U1/U2): their meaning isn't generic. */
export function isManufacturerDtc(code: string): boolean {
  const [letter, digit, next] = code;
  if (digit === "1") return true;
  if (letter === "P") return digit === "3" && next !== undefined && "0123".includes(next);
  return digit === "2";
}

const AREAS: Record<string, string> = {
  P: "Powertrain",
  C: "Chassis",
  B: "Body",
  U: "Network",
};

/** SAE J2012 groups for generic powertrain codes, by the third character. */
const POWERTRAIN_SYSTEMS: Record<string, Record<string, string>> = {
  "0": {
    "0": "Fuel and air metering, auxiliary emission controls",
    "1": "Fuel and air metering",
    "2": "Fuel and air metering (injectors)",
    "3": "Ignition system or misfire",
    "4": "Auxiliary emission controls",
    "5": "Vehicle speed, idle control and auxiliary inputs",
    "6": "Computer and auxiliary outputs",
    "7": "Transmission",
    "8": "Transmission",
    "9": "Transmission",
    A: "Hybrid propulsion",
    B: "Hybrid propulsion",
    C: "Hybrid propulsion",
  },
  "2": {
    "0": "Fuel and air metering, auxiliary emission controls",
    "1": "Fuel and air metering",
    "2": "Fuel and air metering",
    "3": "Ignition system or misfire",
    "4": "Auxiliary emission controls",
    "5": "Auxiliary inputs",
    "6": "Computer and auxiliary outputs",
    "7": "Transmission",
    "8": "Transmission",
    "9": "Fuel and air metering, auxiliary emission controls",
    A: "Fuel and air metering, auxiliary emission controls",
  },
};

/** "Powertrain · Ignition system or misfire": the area, and the system when the code is generic. */
export function dtcSystem(code: string): string {
  const area = AREAS[code[0] ?? ""] ?? "Unknown";
  const system = code[0] === "P" ? POWERTRAIN_SYSTEMS[code[1] ?? ""]?.[code[2] ?? ""] : undefined;
  return system ? `${area} · ${system}` : area;
}

export type MonitorState = "COMPLETE" | "INCOMPLETE" | "UNSUPPORTED";

export type MonitorStatus = {
  milOn: boolean;
  /** Confirmed emissions-related codes, as the ECU counts them. */
  confirmedCount: number;
  ignition: "SPARK" | "COMPRESSION";
  /** The readiness monitors, in J1979 order. */
  monitors: { name: string; state: MonitorState }[];
};

const COMMON_MONITORS = ["Misfire", "Fuel system", "Components"];
/** Bits 0–7 of bytes C (supported) and D (not complete); null bits are reserved. */
const SPARK_MONITORS = [
  "Catalyst",
  "Heated catalyst",
  "Evaporative system",
  "Secondary air system",
  "Gasoline particulate filter",
  "Oxygen sensor",
  "Oxygen sensor heater",
  "EGR or VVT system",
];
const COMPRESSION_MONITORS = [
  "NMHC catalyst",
  "NOx / SCR",
  null,
  "Boost pressure",
  null,
  "Exhaust gas sensor",
  "Particulate filter",
  "EGR or VVT system",
];

/** Every monitor name `decodeMonitorStatus` gives: a saved scan's are checked against them. */
export const MONITOR_NAMES: readonly string[] = [
  ...new Set([...COMMON_MONITORS, ...SPARK_MONITORS, ...COMPRESSION_MONITORS]),
].filter((name) => name !== null);

const monitorState = (supported: boolean, incomplete: boolean): MonitorState =>
  !supported ? "UNSUPPORTED" : incomplete ? "INCOMPLETE" : "COMPLETE";

/** 41 01 A B C D → the check-engine light, the code count and the readiness monitors. */
export function decodeMonitorStatus(bytes: readonly number[]): MonitorStatus | null {
  if (bytes[0] !== 0x41 || bytes[1] !== 0x01 || bytes.length < 6) return null;
  const [a = 0, b = 0, c = 0, d = 0] = bytes.slice(2);
  const compression = (b & 0x08) !== 0;
  const monitors = COMMON_MONITORS.map((name, bit) => ({
    name,
    state: monitorState((b & (1 << bit)) !== 0, (b & (0x10 << bit)) !== 0),
  }));
  (compression ? COMPRESSION_MONITORS : SPARK_MONITORS).forEach((name, bit) => {
    if (name)
      monitors.push({ name, state: monitorState((c & (1 << bit)) !== 0, (d & (1 << bit)) !== 0) });
  });
  return {
    milOn: (a & 0x80) !== 0,
    confirmedCount: a & 0x7f,
    ignition: compression ? "COMPRESSION" : "SPARK",
    monitors,
  };
}

export type DtcUrgency = { level: "PROMPT" | "SOON" | "WATCH"; label: string; reason: string };

/** Faults that can damage the engine or catalytic converter if the car keeps being driven. */
const DAMAGING: [RegExp, string][] = [
  [/^P03(0\d|1[0-2])$/, "Misfires can overheat and damage the catalytic converter."],
  [/^P0217$/, "Overheating can damage the engine."],
  [/^P0524$/, "Low oil pressure can damage the engine."],
];

/**
 * How soon to have a code looked at, with the reason. Built only from what the car reported:
 * how the code was reported and the check-engine light (null when it wasn't read).
 */
export function dtcUrgency(
  code: string,
  kinds: readonly DtcKind[],
  milOn: boolean | null,
): DtcUrgency {
  const confirmed = kinds.includes("STORED") || kinds.includes("PERMANENT");
  const damage = DAMAGING.find(([pattern]) => pattern.test(code))?.[1];
  if (confirmed && damage) {
    return {
      level: "PROMPT",
      label: "Get it checked promptly",
      reason: `Confirmed by the car. ${damage}`,
    };
  }
  if (confirmed) {
    return {
      level: "SOON",
      label: "Get it checked soon",
      reason:
        milOn === true
          ? "Confirmed by the car, and the check-engine light is on."
          : milOn === false
            ? "Confirmed by the car; the check-engine light is off."
            : "Confirmed by the car.",
    };
  }
  return {
    level: "WATCH",
    label: "Keep an eye on it",
    reason: damage
      ? `Seen once, not confirmed yet. ${damage} If the car runs roughly, get it checked.`
      : "Seen once, not confirmed yet. If it happens again, the car stores it and may turn the check-engine light on.",
  };
}

export type DtcCause = { likelihood: "high" | "medium" | "low"; text: string };

export type DtcDescription =
  | { known: true; title: string; causes: DtcCause[] }
  /** Not in the generic list: never given a guessed meaning. */
  | { known: false; manufacturer: boolean };

export type DtcLibrary = {
  /** The OBDex commit the titles come from. */
  commit: string;
  describe: (code: string) => DtcDescription;
};

/** The code titles (OBDex, CC0) and the reviewed causes: about 0.5 MB, so loaded on demand. */
export async function loadDtcLibrary(): Promise<DtcLibrary> {
  const { DTC_TITLES, DTC_CAUSES, OBDEX_COMMIT } = await import("./dtc-library.js");
  const titles = new Map(DTC_TITLES.split("\n").map((line) => [line.slice(0, 5), line.slice(6)]));
  return {
    commit: OBDEX_COMMIT,
    describe(code) {
      const title = titles.get(code);
      if (!title) return { known: false, manufacturer: isManufacturerDtc(code) };
      const causes = (DTC_CAUSES[code] ?? []).map(([likelihood, text]) => ({ likelihood, text }));
      return { known: true, title, causes };
    },
  };
}
