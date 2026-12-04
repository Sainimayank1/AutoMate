/**
 * ELM327 replies → messages per ECU. Pure functions, no I/O. The adapter runs with headers on
 * (`ATH1`), so every data line starts with the sender's address; spaces may be on or off.
 * References: the ELM327 datasheet (replies, multi-frame CAN), ISO 15765-2 (CAN framing).
 */

export type ProtocolFamily = "CAN_11" | "CAN_29" | "LEGACY";

export type Protocol = {
  /** `ATDPN`'s number, 1–9 or A–C. */
  code: string;
  name: string;
  family: ProtocolFamily;
  /** Found by the automatic search (`ATDPN` answered with an "A" prefix). */
  automatic: boolean;
};

const PROTOCOLS: Record<string, [name: string, family: ProtocolFamily]> = {
  "1": ["SAE J1850 PWM (41.6 kbaud)", "LEGACY"],
  "2": ["SAE J1850 VPW (10.4 kbaud)", "LEGACY"],
  "3": ["ISO 9141-2 (5 baud init)", "LEGACY"],
  "4": ["ISO 14230-4 KWP (5 baud init)", "LEGACY"],
  "5": ["ISO 14230-4 KWP (fast init)", "LEGACY"],
  "6": ["ISO 15765-4 CAN (11-bit, 500 kbaud)", "CAN_11"],
  "7": ["ISO 15765-4 CAN (29-bit, 500 kbaud)", "CAN_29"],
  "8": ["ISO 15765-4 CAN (11-bit, 250 kbaud)", "CAN_11"],
  "9": ["ISO 15765-4 CAN (29-bit, 250 kbaud)", "CAN_29"],
  A: ["SAE J1939 CAN (29-bit, 250 kbaud)", "CAN_29"],
  B: ["User CAN 1", "CAN_11"],
  C: ["User CAN 2", "CAN_11"],
};

/** A saved scan's protocol number → its name. */
export const protocolName = (code: string) => PROTOCOLS[code]?.[0] ?? `Protocol ${code}`;

/** `ATDPN` → the protocol in use ("A6" = found automatically, protocol 6). */
export function parseProtocol(lines: string[]): Protocol | null {
  const match = /^(A?)([1-9A-C])$/.exec(lines[0]?.trim().toUpperCase() ?? "");
  if (!match) return null;
  const [name, family] = PROTOCOLS[match[2]];
  return { code: match[2], name, family, automatic: match[1] === "A" };
}

/** `ATRV` → volts ("12.6V"), or null when the adapter didn't give a number. */
export function parseVoltage(lines: string[]): number | null {
  const match = /^(\d{1,2}(?:\.\d{1,2})?)\s*V$/i.exec(lines[0]?.trim() ?? "");
  return match ? Number(match[1]) : null;
}

/** Text up to the `>` prompt → its lines, without the echoed command, status noise or blanks. */
export function replyLines(text: string, command: string): string[] {
  return (
    text
      // Some clones send stray NULs and other control bytes.
      .replace(/[^\x20-\x7e\r\n]/g, "")
      .split(/[\r\n]+/)
      .map((line) => line.trim())
      .filter(
        (line) =>
          line.length > 0 &&
          line.replace(/\s/g, "").toUpperCase() !== command &&
          !/^SEARCHING\.*$/i.test(line) &&
          !/^BUS INIT:\s*\.*\s*OK$/i.test(line),
      )
  );
}

export type ElmFailure =
  | "NO_DATA"
  | "NO_VEHICLE"
  | "BUS_ERROR"
  | "BUFFER_FULL"
  | "NOT_UNDERSTOOD"
  | "STOPPED"
  | "DATA_ERROR"
  | "LOW_POWER";

const FAILURES: [RegExp, ElmFailure][] = [
  [/^NO DATA$/i, "NO_DATA"],
  [/^(UNABLE TO CONNECT|BUS INIT:.*ERROR)$/i, "NO_VEHICLE"],
  [/^(CAN ERROR|BUS ERROR|BUS BUSY|FB ERROR|ERR\d+)$/i, "BUS_ERROR"],
  [/^BUFFER FULL$/i, "BUFFER_FULL"],
  [/^\?$/, "NOT_UNDERSTOOD"],
  [/^STOPPED$/i, "STOPPED"],
  // "<DATA ERROR" can also trail a data line: that line can't be trusted.
  [/(^|<)(DATA ERROR|RX ERROR)$/i, "DATA_ERROR"],
  [/^(LV RESET|ACT ALERT|LP ALERT)$/i, "LOW_POWER"],
];

/** An ELM327 status reply, or null for anything else (data, "OK", text). */
export function elmFailure(line: string): ElmFailure | null {
  return FAILURES.find(([pattern]) => pattern.test(line.trim()))?.[1] ?? null;
}

/** One complete reply from one ECU: the service byte onwards (e.g. 41 0C 1A F8). */
export type EcuMessage = { ecu: string; bytes: number[] };

export type ObdReply =
  | {
      ok: true;
      messages: EcuMessage[];
      /** Lines that weren't usable (malformed, broken multi-frame), kept for debugging. */
      rejected: string[];
    }
  | { ok: false; failure: ElmFailure; text: string };

type Frame = { ecu: string; data: number[]; line: string };

/** Reply lines to an OBD request → each ECU's messages. Never throws on bad input. */
export function parseObdReply(lines: string[], protocol: Protocol): ObdReply {
  const frames: Frame[] = [];
  const rejected: string[] = [];
  let failure: { failure: ElmFailure; text: string } | null = null;

  for (const line of lines) {
    const status = elmFailure(line);
    if (status) {
      failure ??= { failure: status, text: line };
      if (status === "DATA_ERROR") rejected.push(line);
      continue;
    }
    const frame = parseFrame(line, protocol.family);
    if (frame) frames.push(frame);
    else rejected.push(line);
  }

  const messages =
    protocol.family === "LEGACY"
      ? frames.map(({ ecu, data }) => ({ ecu, bytes: data }))
      : assembleCan(frames, rejected);

  if (messages.length > 0) return { ok: true, messages, rejected };
  if (failure) return { ok: false, ...failure };
  if (lines.length === 0) return { ok: false, failure: "NO_DATA", text: "" };
  return { ok: false, failure: "DATA_ERROR", text: lines.join(" ") };
}

const HEADER_LENGTH: Record<ProtocolFamily, number> = { CAN_11: 3, CAN_29: 8, LEGACY: 6 };

function parseFrame(line: string, family: ProtocolFamily): Frame | null {
  const hex = line.replace(/\s/g, "").toUpperCase();
  const headerLength = HEADER_LENGTH[family];
  const body = hex.slice(headerLength);
  if (!/^[0-9A-F]+$/.test(hex) || body.length === 0 || body.length % 2 !== 0) return null;
  const bytes = body.match(/../g)!.map((pair) => parseInt(pair, 16));

  if (family === "LEGACY") {
    // Three header bytes (priority, target, sender), the data, then a checksum byte.
    if (bytes.length < 2) return null;
    return { ecu: hex.slice(4, 6), data: bytes.slice(0, -1), line };
  }
  // A CAN frame carries at most 8 data bytes. 29-bit headers end with the sender's address.
  if (bytes.length > 8) return null;
  const header = hex.slice(0, headerLength);
  return { ecu: family === "CAN_11" ? header : header.slice(6), data: bytes, line };
}

/** ISO 15765-2: single frames, and first frames joined with their consecutive frames per ECU. */
function assembleCan(frames: Frame[], rejected: string[]): EcuMessage[] {
  const messages: EcuMessage[] = [];
  const open = new Map<
    string,
    { length: number; bytes: number[]; next: number; lines: string[] }
  >();

  for (const { ecu, data, line } of frames) {
    const type = data[0] >> 4;
    if (type === 0) {
      const length = data[0] & 0x0f;
      if (length === 0 || length > data.length - 1) rejected.push(line);
      else messages.push({ ecu, bytes: data.slice(1, 1 + length) });
    } else if (type === 1 && data.length >= 2) {
      if (open.has(ecu)) rejected.push(...open.get(ecu)!.lines);
      const length = ((data[0] & 0x0f) << 8) | data[1];
      open.set(ecu, { length, bytes: data.slice(2), next: 1, lines: [line] });
    } else if (type === 2 && open.has(ecu)) {
      const message = open.get(ecu)!;
      if ((data[0] & 0x0f) !== message.next) {
        rejected.push(...message.lines, line);
        open.delete(ecu);
        continue;
      }
      message.bytes.push(...data.slice(1));
      message.lines.push(line);
      message.next = (message.next + 1) & 0x0f;
      if (message.bytes.length >= message.length) {
        messages.push({ ecu, bytes: message.bytes.slice(0, message.length) });
        open.delete(ecu);
      }
    } else {
      rejected.push(line);
    }
  }
  // A multi-frame reply that never completed.
  for (const message of open.values()) rejected.push(...message.lines);
  return messages;
}
