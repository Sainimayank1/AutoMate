import { decodeObdPid, decodeSupportedPids, type ObdPid, pidHex } from "@automate/shared";

import { type EcuMessage, parseObdReply, type Protocol } from "./elm-parse";
import type { Elm327 } from "./elm327";

/** Service 01 PIDs the car supports, each with the ECUs that support it. */
export type SupportedPids = ReadonlyMap<number, readonly string[]>;

/**
 * Asks for the supported-PID bitmaps (01 00, 01 20, 01 40…) while any ECU says the next block
 * exists. `first` is 01 00's reply, already read while connecting.
 */
export async function discoverSupportedPids(
  elm: Elm327,
  protocol: Protocol,
  first: string[],
): Promise<SupportedPids> {
  const supported = new Map<number, string[]>();
  let lines = first;
  for (let block = 0x00; block <= 0xe0; block += 0x20) {
    const reply = parseObdReply(lines, protocol);
    if (!reply.ok) break;
    let more = false;
    for (const { ecu, bytes } of reply.messages) {
      const bitmap = bytes[1] === block ? decodeSupportedPids(bytes) : null;
      if (!bitmap) continue;
      more ||= bitmap.more;
      for (const pid of bitmap.pids) supported.set(pid, [...(supported.get(pid) ?? []), ecu]);
    }
    if (!more || block === 0xe0) break;
    lines = await elm.send(`01${pidHex(block + 0x20)}`);
  }
  return supported;
}

/** Why a reading isn't a number. */
export type ReadingProblem =
  /** NO DATA, or the car stopped answering (ignition off). */
  | "NO_ANSWER"
  /** The ECU replied with a negative response. */
  | "REFUSED"
  /** Garbled, wrong PID or too short. */
  | "UNREADABLE"
  /** Decoded, but not a value the sensor can really read. */
  | "OUT_OF_RANGE";

export type PidReading =
  | { state: "valid"; value: number; ecu: string; at: number }
  | { state: "unavailable" | "invalid"; problem: ReadingProblem; at: number };

/** The engine ECU's address on CAN (7E8) and on the older protocols and 29-bit CAN (10). */
const ENGINE_ECUS = new Set(["7E8", "10"]);

/** The engine's answer first, then the others by address. */
export const byEnginePreference = (a: string, b: string) =>
  Number(ENGINE_ECUS.has(b)) - Number(ENGINE_ECUS.has(a)) || a.localeCompare(b);

export const isEngineEcu = (ecu: string) => ENGINE_ECUS.has(ecu);

/** Reads one PID. Several ECUs may answer: the engine's valid answer wins. */
export async function readPid(
  elm: Elm327,
  protocol: Protocol,
  definition: ObdPid,
): Promise<PidReading> {
  const lines = await elm.send(`01${pidHex(definition.pid)}`);
  const at = Date.now();
  const reply = parseObdReply(lines, protocol);
  if (!reply.ok) {
    return reply.failure === "NO_DATA" || reply.failure === "NO_VEHICLE"
      ? { state: "unavailable", problem: "NO_ANSWER", at }
      : { state: "invalid", problem: "UNREADABLE", at };
  }
  const answers = reply.messages
    .filter(({ bytes }) => bytes[0] === 0x41 && bytes[1] === definition.pid)
    .sort((x, y) => byEnginePreference(x.ecu, y.ecu))
    .map(({ ecu, bytes }) => ({ ecu, result: decodeObdPid(definition, bytes) }));
  for (const { ecu, result } of answers) {
    if (result.ok) return { state: "valid", value: result.value, ecu, at };
  }
  if (answers[0] && !answers[0].result.ok) {
    const outOfRange = answers[0].result.reason === "OUT_OF_RANGE";
    return { state: "invalid", problem: outOfRange ? "OUT_OF_RANGE" : "UNREADABLE", at };
  }
  // 7F 01 xx: the ECU understood and declined.
  return reply.messages.some(({ bytes }) => bytes[0] === 0x7f && bytes[1] === 0x01)
    ? { state: "unavailable", problem: "REFUSED", at }
    : { state: "invalid", problem: "UNREADABLE", at };
}

/** A 17-character VIN (ISO 3779: no I, O or Q). */
const VIN = /^[A-HJ-NPR-Z0-9]{17}$/;

/**
 * Service 09 PID 02 replies → the VIN, the engine's first. CAN sends one assembled message
 * (49 02 01 + 17 characters); the older protocols five (49 02 01…05, four bytes each, the first
 * padded with zeros). Counts, sequence numbers and padding aren't letters or digits, so only those
 * are kept.
 */
export function decodeVin(messages: readonly EcuMessage[]): string | null {
  const ecus = [...new Set(messages.map(({ ecu }) => ecu))].sort(byEnginePreference);
  for (const ecu of ecus) {
    const text = messages
      .filter(
        (message) => message.ecu === ecu && message.bytes[0] === 0x49 && message.bytes[1] === 0x02,
      )
      .sort((x, y) => (x.bytes[2] ?? 0) - (y.bytes[2] ?? 0))
      .flatMap(({ bytes }) => bytes.slice(2))
      .filter((byte) => (byte >= 0x30 && byte <= 0x39) || (byte >= 0x41 && byte <= 0x5a))
      .map((byte) => String.fromCharCode(byte))
      .join("");
    const vin = text.slice(-17);
    if (VIN.test(vin)) return vin;
  }
  return null;
}

/** The car's VIN, read only to confirm the car before saving a scan and never stored; null if it gives none. */
export async function readVin(elm: Elm327, protocol: Protocol): Promise<string | null> {
  const reply = parseObdReply(await elm.send("0902"), protocol);
  return reply.ok ? decodeVin(reply.messages) : null;
}

/** The VIN saved in Garage may be the full 17 characters or the chassis number's last ones. */
export const vinMatches = (vin: string, saved: string) =>
  saved.length >= 17 ? vin === saved : vin.endsWith(saved);
